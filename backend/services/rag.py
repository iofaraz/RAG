import re

from rag.rag_pipeline import GRAPH_UNAVAILABLE_NOTE, answer_question

WARNING_GRAPH_UNAVAILABLE = "Knowledge graph unavailable; answer uses vector retrieval only."
WARNING_FACTS_FALLBACK = (
    "The AI explanation mentioned values that are not in the retrieved records, "
    "so the retrieved values are listed instead."
)


def _detail_from_document(nutrition: dict, document: str) -> str | None:
    """'21.62 g protein' for the first nutrient, using the unit in the document."""
    if not nutrition:
        return None
    nutrient, value = next(iter(nutrition.items()))
    if value is None:
        return None
    label = str(nutrient).replace("_", " ")
    match = re.search(
        rf"^\s*{re.escape(label)}\s*:\s*([-+]?\d*\.?\d+)\s*(\S+)",
        document or "",
        flags=re.IGNORECASE | re.MULTILINE,
    )
    if match:
        return f"{match.group(1)} {match.group(2)} {label}"
    return f"{value} {label}"


async def answer_query(query: str, history: list[str] | None = None) -> dict:
    result = await answer_question(query, history=history or [])

    sources = []
    seen_sources = set()
    for source in result.get("sources", []):
        nutrition = source.get("nutrition") or {}
        detail = source.get("detail") or _detail_from_document(nutrition, source.get("document", ""))
        name = source.get("food_name") or "Unknown food"
        key = source.get("food_id") or (
            " ".join(str(name).split()).casefold(),
            " ".join(str(detail).split()).casefold() if detail is not None else None,
        )
        if key in seen_sources:
            continue
        seen_sources.add(key)
        sources.append({
            "name": name,
            "detail": detail,
            "score": source.get("score"),
            "food_id": source.get("food_id"),
            "food_type": source.get("food_type"),
            "nutrition": nutrition,
            "basis": source.get("basis"),
            "source": source.get("source"),
        })

    graph_context = result.get("graph_context", {}) or {}
    warnings = []
    if GRAPH_UNAVAILABLE_NOTE in graph_context.get("notes", []):
        warnings.append(WARNING_GRAPH_UNAVAILABLE)
    if result.get("answer_source") == "retrieved_facts":
        warnings.append(WARNING_FACTS_FALLBACK)

    resolved = result.get("resolved_question")
    return {
        "answer": result.get("answer", ""),
        "answer_source": result.get("answer_source", "llm"),
        "resolved_query": resolved if resolved and resolved != query else None,
        "sources": sources,
        "graph_results": graph_context,
        "warnings": warnings,
    }
