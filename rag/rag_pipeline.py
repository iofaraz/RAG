"""
Retrieval-augmented answer generation.

    answer_question("Which foods are rich in calcium?", history=[...])

1. Resolve short follow-ups ("what about iron?") against the previous question.
2. Retrieve in parallel from ChromaDB (semantic) and Neo4j (graph).
3. Quantitative intents (rankings, amounts, comparisons) are rendered directly
   from graph rows - no LLM arithmetic.
4. Otherwise the LLM answers from the combined context, and the answer is
   rejected in favour of a plain list of retrieved facts if it contains any
   number, range, serving basis or table food that is not in the context.

Every result says how its answer was produced (`answer_source`):
    "database"         table rendered from knowledge-graph rows
    "llm"              LLM explanation that passed the grounding check
    "retrieved_facts"  LLM answer rejected; retrieved values listed instead
    "none"             no usable records (fixed message)
"""
import asyncio
import logging
import os
import re

from graph.graph_retriever import GraphUnavailable, format_for_llm, retrieve_from_graph

from .followup import resolve_followup
from .llm_client import generate_answer
from .retriever import retrieve_foods

logger = logging.getLogger(__name__)
GRAPH_RETRIEVAL_TIMEOUT_SECONDS = float(os.getenv("GRAPH_RETRIEVAL_TIMEOUT_SECONDS", "5"))
GRAPH_UNAVAILABLE_NOTE = "Knowledge graph unavailable."
NUMBER_PATTERN = re.compile(r"(?<!\w)\d+(?:\.\d+)?(?!\w)")
RANGE_PATTERN = re.compile(r"\b\d+(?:\.\d+)?\s*[–-]\s*\d+(?:\.\d+)?\b")
UNSUPPORTED_BASIS_PATTERN = re.compile(
    r"\b(?:typical serving|per (?:the )?(?:listed )?serving|portion shown|whole foods?)\b",
    flags=re.IGNORECASE,
)


CATEGORY_SOURCE_LABELS = {
    "usda_food_category": "USDA food category",
    "usda_sr_food_group": "USDA SR food group",
    "usda_wweia": "USDA WWEIA category",
    "derived_name_prefix": "from the food name (not a USDA category)",
}


def _fmt(value):
    """Amounts as people read them: at most 2 decimals, no trailing zeros (18.4062 -> 18.41)."""
    if not isinstance(value, (int, float)):
        return str(value)
    return f"{round(float(value), 2):g}"


def _has_unsupported_numbers(answer, context):
    context_normalized = context.casefold()
    if any(
        phrase.casefold() not in context_normalized
        for phrase in UNSUPPORTED_BASIS_PATTERN.findall(answer)
    ):
        return True

    if any(match.group(0).casefold() not in context_normalized for match in RANGE_PATTERN.finditer(answer)):
        return True

    context_tokens = set(re.findall(r"[a-z0-9]+", context_normalized))
    for line in answer.splitlines():
        if not line.lstrip().startswith("|"):
            continue
        cells = [cell.strip().strip("*").strip() for cell in line.strip().strip("|").split("|")]
        if not cells or cells[0].casefold().startswith("food ("):
            continue
        food_tokens = re.findall(r"[a-z0-9]+", cells[0].casefold())
        if food_tokens and any(token not in context_tokens for token in food_tokens):
            return True

    context_numbers = NUMBER_PATTERN.findall(context)
    context_values = [float(number) for number in context_numbers]
    exact_numbers = set(context_numbers)

    for number in NUMBER_PATTERN.findall(answer):
        if number in exact_numbers:
            continue

        precision = len(number.partition(".")[2])
        value = float(number)
        if not any(round(context_value, precision) == value for context_value in context_values):
            return True

    return False


def _retrieved_facts_summary(results, graph_result):
    facts = []
    seen = set()

    def add_fact(food, value, unit, nutrient, basis=None):
        if food is None or value is None:
            return
        key = (str(food).strip().casefold(), str(value), str(unit).casefold(), str(nutrient).casefold())
        if key in seen:
            return
        seen.add(key)
        shown = f"{value:g}" if isinstance(value, (int, float)) else str(value)
        measurement = " ".join(str(part) for part in (shown, unit, nutrient) if part not in (None, ""))
        if basis:
            measurement = f"{measurement} ({basis})"
        facts.append(f"{food}: {measurement}")

    for item in graph_result.get("results", []):
        add_fact(item.get("food"), item.get("amount"), item.get("unit"), item.get("nutrient"), item.get("basis"))

    for item in results:
        unit = item.get("unit")
        if unit is None and item.get("nutrient"):
            label = re.escape(str(item.get("nutrient_label") or item["nutrient"]).replace("_", " "))
            match = re.search(rf"^\s*{label}\s*:\s*[-+]?\d*\.?\d+\s*(\S+)", item.get("document", ""), re.I | re.M)
            unit = match.group(1) if match else None
        add_fact(
            item.get("food"),
            item.get("value"),
            unit,
            item.get("nutrient_label") or item.get("nutrient"),
            "per 100 g" if item.get("value") is not None else None,
        )

    if not facts:
        return "The retrieved records do not provide enough detail to answer this question."
    return "The retrieved records report: " + "; ".join(facts) + "."


def build_context(results):
    return "\n\n".join(f"Food {i}:\n{result['document'].strip()}" for i, result in enumerate(results, start=1))


def _vector_sources(results):
    sources = []
    for item in results:
        detail = None
        if item.get("value") is not None:
            detail = f"{item['value']:g} {item.get('unit') or ''} {item.get('nutrient_label') or item.get('nutrient')} (per 100 g)"
            detail = " ".join(detail.split())
        sources.append({
            "food_id": item.get("food_id"),
            "food_name": item.get("food"),
            "food_type": item.get("food_type"),
            "nutrition": item.get("nutrition") or ({item["nutrient"]: item["value"]} if item.get("nutrient") else {}),
            "detail": detail,
            "score": item.get("score"),
            "basis": "per 100 g",
            "source": item.get("source") or "USDA FoodData Central",
            "document": item.get("document", ""),
        })
    return sources


def _graph_sources(graph_result):
    rows = graph_result.get("results", [])
    grouped = {}

    def entry(food_id, name, food_type):
        key = food_id if food_id is not None else str(name).strip().casefold()
        return grouped.setdefault(key, {
            "food_id": food_id, "food_name": name, "food_type": food_type,
            "nutrition": {}, "units": {}, "categories": [],
            "basis": "per 100 g", "source": "USDA FoodData Central",
        })

    for food in graph_result.get("entities", {}).get("foods", []):
        if food.get("name"):
            entry(food.get("fdc_id"), food["name"], food.get("data_type"))
    for row in rows:
        if not row.get("food"):
            continue
        source = entry(row.get("fdc_id"), row["food"], row.get("data_type"))
        source["food_type"] = source["food_type"] or row.get("data_type")
        if row.get("basis"):
            source["basis"] = row["basis"]
        if row.get("source"):
            source["source"] = row["source"]
        nutrient = row.get("nutrient_key") or row.get("nutrient")
        if nutrient and row.get("amount") is not None:
            source["nutrition"][nutrient] = row["amount"]
            source["units"][nutrient] = row.get("unit", "")
        if row.get("category") and row["category"] not in source["categories"]:
            source["categories"].append(row["category"])

    out = []
    for source in grouped.values():
        parts = [
            " ".join(f"{_fmt(value)} {source['units'].get(key, '')} {key.replace('_', ' ')}".split())
            for key, value in source["nutrition"].items()
        ]
        if parts:
            detail = f"{'; '.join(parts)} ({source['basis']})"
        elif source["categories"]:
            detail = "Category: " + ", ".join(source["categories"])
        else:
            detail = None
        out.append({
            "food_id": source["food_id"], "food_name": source["food_name"], "food_type": source["food_type"],
            "nutrition": source["nutrition"], "detail": detail,
            "basis": source["basis"], "source": source["source"],
        })
    return out


def _structured_answer(graph_result):
    """Render database-backed quantitative intents without asking the LLM to do arithmetic."""
    intent = graph_result.get("intent")
    rows = graph_result.get("results", [])
    if intent == "food_comparison":
        foods = graph_result.get("entities", {}).get("foods", [])
        if len(foods) < 2:
            return "I couldn't reliably match at least two foods in the USDA records. Please clarify the food names."
        by_key = {}
        for row in rows:
            by_key.setdefault(row.get("nutrient_key"), {})[row.get("fdc_id")] = row
        sections = []
        for nutrient_key in graph_result.get("entities", {}).get("nutrients", []):
            nutrient_rows = by_key.get(nutrient_key, {})
            sample = next((r for r in nutrient_rows.values() if r), {})
            label = sample.get("nutrient") or nutrient_key.replace("_", " ").title()
            unit = sample.get("unit", "")
            values = [nutrient_rows.get(food.get("fdc_id")) for food in foods]
            sections.append(f"**{label} comparison (per 100 g)**\n\n| Food | {label} |\n| --- | ---: |\n" + "\n".join(
                f"| {food['name']} | {_fmt(row['amount'])} {row.get('unit', unit)} |" if row else f"| {food['name']} | Not available |"
                for food, row in zip(foods, values)
            ))
            present = [(food, row) for food, row in zip(foods, values) if row is not None]
            if len(present) >= 2:
                low, high = min(present, key=lambda pair: pair[1]["amount"]), max(present, key=lambda pair: pair[1]["amount"])
                difference = high[1]["amount"] - low[1]["amount"]
                pct = (difference / low[1]["amount"] * 100) if low[1]["amount"] else None
                if difference == 0:
                    conclusion = f"**Result:** Both foods have the same recorded {label.lower()} value per 100 g."
                else:
                    conclusion = f"**Result:** {high[0]['name']} has {_fmt(difference)} {unit} more {label.lower()} per 100 g"
                    if pct is not None:
                        conclusion += f" ({pct:.1f}% more than {low[0]['name']})."
                    else:
                        conclusion += " (percentage difference is undefined because the lower value is zero)."
                sections.append(conclusion)
        if not sections:
            return "The matched foods do not have recorded values for the requested comparison."
        states = {}
        for food in foods:
            match = re.search(r"\b(raw|cooked|boiled|roasted|baked|fried|dried)\b", food["name"], re.I)
            states[food["name"]] = match.group(1).lower() if match else "unspecified"
        state_note = ""
        if len(set(states.values())) > 1:
            state_note = " Preparation labels differ or are unspecified: " + ", ".join(f"{name} ({state})" for name, state in states.items()) + "."
        prep = "Food descriptions retain USDA preparation labels; values are not adjusted across forms." + state_note
        ambiguity_notes = [note for note in graph_result.get("notes", []) if "matches multiple" in note]
        if ambiguity_notes:
            prep += " " + " ".join(ambiguity_notes)
        sections.append(f"**Data note:** Values are USDA records per 100 g. {prep}")
        return "\n\n".join(sections)

    if intent == "food_category" and rows:
        lines = [f"| {r['food']} | {r['category']} | {CATEGORY_SOURCE_LABELS.get(r.get('category_source'), r.get('category_source') or '')} |" for r in rows]
        answer = "**Food categories in the matched USDA records**\n\n| Food | Category | Source |\n| --- | --- | --- |\n" + "\n".join(lines)
        ambiguity = [n for n in graph_result.get("notes", []) if "match" in n]
        if ambiguity:
            answer += "\n\n" + " ".join(ambiguity)
        return answer

    if intent in {"food_nutrients", "food_nutrient_amount", "nutrient_foods"} and rows:
        sections = []
        nutrients = graph_result.get("entities", {}).get("nutrients", [])
        if not nutrients:
            nutrients = list(dict.fromkeys(r.get("nutrient_key") for r in rows if r.get("nutrient_key")))
        for nutrient in nutrients:
            nutrient_rows = [r for r in rows if r.get("nutrient_key") == nutrient]
            if not nutrient_rows:
                continue
            label = nutrient_rows[0].get("nutrient", nutrient.title())
            title = f"Foods ranked by {label.lower()} per 100 g" if intent == "nutrient_foods" else f"{label} in the matched food records (per 100 g)"
            sections.append(f"**{title}**\n\n| Food | {label} |\n| --- | ---: |\n" + "\n".join(
                f"| {r['food']} | {_fmt(r['amount'])} {r['unit']} |" for r in nutrient_rows
            ))
            if intent == "nutrient_foods":
                sections[-1] += f"\n\nShowing {len(nutrient_rows)} records, sorted by {label.lower()} amount per 100 g."
        if sections:
            sections.append("**Data note:** Values are USDA records per 100 g. A concentration ranking is not a serving-size ranking." if intent == "nutrient_foods" else "**Data note:** USDA values are per 100 g; zero is a recorded value and omitted foods have unavailable measurements.")
            if intent == "food_nutrient_amount" and re.search(r"\b(serving|portion|one|\d+\s*(?:g|gram))\b", graph_result.get("query", ""), re.I):
                sections.append("No matching gram-weight portion data is available, so the result is reported per 100 g.")
            return "\n\n".join(sections)
    return None


async def _graph_lookup(question):
    try:
        return await asyncio.wait_for(
            asyncio.to_thread(retrieve_from_graph, question),
            timeout=GRAPH_RETRIEVAL_TIMEOUT_SECONDS,
        )
    except GraphUnavailable:
        logger.info("Knowledge graph unavailable; continuing with ChromaDB only")
    except Exception:
        logger.exception("Neo4j retrieval failed; continuing with ChromaDB only")
    return {"intent": "unknown", "confidence": "none", "results": [], "notes": [GRAPH_UNAVAILABLE_NOTE]}


async def answer_question(question, history=None):
    resolved = resolve_followup(question, history)
    if resolved != question:
        logger.info("Follow-up resolved: %r -> %r", question, resolved)

    logger.info("Retrieval started")
    results, graph_result = await asyncio.gather(
        asyncio.to_thread(retrieve_foods, resolved),
        _graph_lookup(resolved),
    )
    logger.info(
        "Retrieval completed: %d vector results, graph intent=%s rows=%d",
        len(results), graph_result.get("intent"), len(graph_result.get("results", [])),
    )

    chroma_context = build_context(results)
    graph_context = format_for_llm(graph_result, max_rows=40) if graph_result.get("results") else ""
    context = (
        "VECTOR DATABASE RESULTS (USDA records, values per 100 g):\n"
        f"{chroma_context or '(none)'}\n\n"
        "KNOWLEDGE GRAPH RESULTS:\n"
        f"{graph_context or '(none)'}"
    )

    structured_answer = _structured_answer(graph_result)
    if structured_answer is not None:
        answer, answer_source = structured_answer, "database"
    elif graph_result.get("intent") == "general_explanation":
        answer = "The available USDA records contain food nutrient measurements, but not enough evidence to explain this general nutrition concept reliably."
        answer_source = "none"
    elif not results and not graph_result.get("results"):
        answer = "I couldn't find nutrition records that reliably answer this question. Try a specific food or nutrient."
        answer_source = "none"
    else:
        prompt = f"""You are Nutrix, an AI nutrition information assistant.

Answer the user's question using ONLY the nutrition data provided in the context below.

Rules:
- Do not invent nutrition values.
- Do not use nutrition facts that are not present in the context.
- State only food and nutrient facts directly supported by a retrieved record.
- Do not add general nutrition knowledge or combine values from different foods.
- Do not explain how nutrients work in the body (absorption, deficiencies, health effects,
  which nutrients help each other) unless that statement is in the context. Report only
  what the records contain.
- All values are per 100 g of food; do not convert them to servings.
- Relationships marked "curated" are general statements, not USDA measurements.
- If the available data is insufficient, clearly say so.
- Keep the answer concise and easy to understand.
- Mention relevant food names and nutrition values when appropriate.
- This is general nutrition information, not medical diagnosis or treatment.

User question:
{resolved}

Retrieved nutrition data:
{context}
"""
        logger.info("LLM request started")
        answer = await generate_answer(prompt)
        answer_source = "llm"
        if _has_unsupported_numbers(answer, context):
            logger.warning("LLM answer included values outside retrieved context; using retrieved facts")
            answer = _retrieved_facts_summary(results, graph_result)
            answer_source = "retrieved_facts"
        logger.info("LLM request completed")

    sources = _graph_sources(graph_result) if graph_result.get("results") else _vector_sources(results)

    return {
        "question": question,
        "resolved_question": resolved,
        "answer": answer,
        "answer_source": answer_source,
        "sources": sources,
        "graph_context": graph_result,
        "retrieval_metadata": {
            "retrieval_method": "chromadb+neo4j" if graph_result.get("results") else "chromadb",
            "top_k": len(results),
            "nutrient": results[0]["nutrient"] if results else None,
        },
    }
