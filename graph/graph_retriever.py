"""
Graph retrieval over the Neo4j knowledge graph.

    from graph.graph_retriever import retrieve_from_graph
    retrieve_from_graph("What nutrients does salmon contain?")

Design: a tiny rule-based parser finds entities (nutrients, goals, categories,
a food phrase) and picks one of 7 intents; Cypher does ALL the actual
retrieval. If nothing in the question can be tied to something that exists in
the graph, the result is empty with confidence "none" - never a guess.

Response envelope (always the same keys, always JSON-serialisable):

    {
      "query": str,
      "intent": "food_nutrients" | "food_nutrient_amount" | "nutrient_foods" |
                "food_category" | "category_foods" | "goal_nutrients" |
                "goal_foods" | "unknown",
      "confidence": "high" | "low" | "none",
      "entities": {"food_term", "foods", "nutrients", "goals", "categories"},
      "results": [ {... "relationship": "CONTAINS" | "BELONGS_TO" | "SUPPORTS" | path ...} ],
      "notes": [str]
    }

confidence: "high"  = intent understood and every entity resolved in the graph
            "low"   = answered, but the food phrase was ambiguous (we used the best few matches)
            "none"  = nothing could be grounded in the graph; results == []
"""
from __future__ import annotations

import json
import logging
import re
import sys
import threading
import time

from . import schema
from .seed_knowledge import GOALS

log = logging.getLogger(__name__)

# ------------------------------------------------------------------ vocabulary
STOPWORDS = set("""
a an the of in on at to for with and or from by as is are was were be been do does did has have had one two
what which who whom whose how why when where much many more most some any all
tell me show give list find get name please can could would should i we you it its
food foods nutrient nutrients nutrition nutritional vitamin vitamins mineral minerals
contain contains containing contained high higher rich richest source sources good best great
amount amounts content level levels per gram grams g mg ug kcal serving
category categories belong belongs belonging type kind group class classified
associated association support supports supporting help helps related relate relates linked
eat eating meal meals diet that these those there their them
compare comparison versus vs both provide provides containing which good sources for everyday foods
top rank ranked ranking first second third fourth fifth five six seven eight nine ten
low lower lowest less least highest lot lots very quantity quantities amount levels
including include includes also even product products supplement supplements
deficiency deficiencies deficient deficit lack lacking shortage boost boosting increase increasing improve improving raise
intake needs need needed someone people person adults adult kids children my your daily healthy health
""".split())

FOOD_WORDS = {"food", "foods", "eat", "eating", "meal", "meals", "diet"}
CATEGORY_WORDS = {"category", "categories", "belong", "belongs", "belonging", "type", "kind", "group", "class", "classified"}
NUTRIENT_LIST_WORDS = {"nutrient", "nutrients", "nutrition", "nutritional", "vitamin", "vitamins", "mineral", "minerals",
                       "contain", "contains", "containing"}


def _norm(text: str) -> str:
    return " ".join(re.sub(r"[^a-z0-9]+", " ", text.lower()).split())


def _build_alias_map(pairs):
    m = {}
    for key, aliases in pairs:
        for a in aliases:
            m[_norm(a)] = key
    return m


NUTRIENT_ALIASES = _build_alias_map((n.key, n.aliases) for n in schema.NUTRIENTS)
GOAL_ALIASES = _build_alias_map((g[0], g[3]) for g in GOALS)

# Everyday words for the USDA SR food groups, used only in explicit
# "foods in the X category" questions. A word maps to a group only if that
# group exists in the graph.
CATEGORY_ALIASES = {
    "fish": "Finfish and Shellfish Products", "seafood": "Finfish and Shellfish Products",
    "shellfish": "Finfish and Shellfish Products",
    "dairy": "Dairy and Egg Products", "egg": "Dairy and Egg Products", "eggs": "Dairy and Egg Products",
    "beef": "Beef Products", "pork": "Pork Products", "poultry": "Poultry Products",
    "vegetable": "Vegetables and Vegetable Products", "vegetables": "Vegetables and Vegetable Products",
    "fruit": "Fruits and Fruit Juices", "fruits": "Fruits and Fruit Juices",
    "legume": "Legumes and Legume Products", "legumes": "Legumes and Legume Products",
    "beans": "Legumes and Legume Products",
    "nuts": "Nut and Seed Products", "seeds": "Nut and Seed Products",
    "cereal": "Breakfast Cereals", "cereals": "Breakfast Cereals",
    "grains": "Cereal Grains and Pasta", "grain": "Cereal Grains and Pasta", "pasta": "Cereal Grains and Pasta",
    "sweets": "Sweets", "snacks": "Snacks", "drinks": "Beverages", "beverages": "Beverages",
    "spices": "Spices and Herbs", "herbs": "Spices and Herbs",
    "baked goods": "Baked Products", "baked": "Baked Products", "bakery": "Baked Products",
    "fats": "Fats and Oils", "oils": "Fats and Oils",
    "soups": "Soups, Sauces, and Gravies", "sauces": "Soups, Sauces, and Gravies",
    "baby food": "Baby Foods", "baby foods": "Baby Foods", "fast food": "Fast Foods",
    "lamb": "Lamb, Veal, and Game Products", "veal": "Lamb, Veal, and Game Products",
    "game": "Lamb, Veal, and Game Products",
    "sausages": "Sausages and Luncheon Meats", "luncheon meats": "Sausages and Luncheon Meats",
    "restaurant": "Restaurant Foods",
}


def _extract_aliases(text: str, alias_map: dict[str, str]):
    """Find aliases (longest first, optional plural 's'), remove them from the text."""
    found: list[str] = []
    for alias in sorted(alias_map, key=len, reverse=True):
        pat = re.compile(rf"(?<![a-z0-9]){re.escape(alias)}(?:s|es)?(?![a-z0-9])")
        if pat.search(text):
            key = alias_map[alias]
            if key not in found:
                found.append(key)
            text = pat.sub(" ", text)
    return " ".join(text.split()), found


NUMBER_WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6,
                "seven": 7, "eight": 8, "nine": 9, "ten": 10}


def requested_limit(query: str, default: int) -> int:
    match = re.search(r"\b(?:top|first|show|list|give me)\s+(?:the\s+)?(?:top\s+)?(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b", _norm(query))
    if not match:
        return default
    count = NUMBER_WORDS.get(match.group(1), int(match.group(1)) if match.group(1).isdigit() else default)
    return max(1, min(25, count))


# ------------------------------------------------------------- food name matching
def _singular(tok: str) -> str:
    if len(tok) > 4 and tok.endswith("ies"):
        return tok[:-3] + "y"
    if len(tok) > 3 and tok.endswith("oes"):
        return tok[:-2]
    if len(tok) > 3 and tok.endswith("s") and not tok.endswith("ss"):
        return tok[:-1]
    return tok


def food_patterns(tokens: list[str]) -> list[str]:
    """One full-match regex per token: whole word, singular/plural tolerant.
    Used with Cypher `=~` against Food.name_lower; ALL patterns must match."""
    pats = []
    for tok in tokens:
        base = _singular(tok)
        variants = {tok, base, base + "s", base + "es"}
        if base.endswith("y"):
            variants.add(base[:-1] + "ies")
        alt = "|".join(sorted(re.escape(v) for v in variants))
        pats.append(rf".*\b(?:{alt})\b.*")
    return pats


# ------------------------------------------------------------------ Cypher
Q_FIND_FOODS = """
MATCH (f:Food)
WHERE ALL(p IN $patterns WHERE f.name_lower =~ p)
WITH f ORDER BY CASE f.data_type WHEN 'foundation_food' THEN 0 WHEN 'sr_legacy_food' THEN 1 ELSE 2 END,
                size(f.name), f.name
WITH collect(f) AS fs
RETURN size(fs) AS total,
       [x IN fs[0..$limit] | {fdc_id: x.fdc_id, name: x.name, data_type: x.data_type}] AS foods
"""

Q_FOOD_NUTRIENTS = """
MATCH (f:Food)-[r:CONTAINS]->(n:Nutrient)
WHERE f.fdc_id IN $fdc_ids
  AND ($keys IS NULL OR n.key IN $keys)
  AND ($include_zero OR r.amount > 0)
RETURN f.fdc_id AS fdc_id, f.name AS food, f.data_type AS data_type,
       n.name AS nutrient, n.key AS nutrient_key, r.amount AS amount, r.unit AS unit,
       r.basis AS basis, r.source AS source
ORDER BY f.fdc_id, n.sort_order
"""

Q_NUTRIENT_FOODS = """
MATCH (f:Food)-[r:CONTAINS]->(n:Nutrient {key: $key})
WHERE r.amount >= 0
RETURN f.fdc_id AS fdc_id, f.name AS food, f.data_type AS data_type,
       n.name AS nutrient, n.key AS nutrient_key, r.amount AS amount, r.unit AS unit,
       r.basis AS basis, r.source AS source
ORDER BY CASE WHEN $ascending THEN r.amount END ASC,
         CASE WHEN NOT $ascending THEN r.amount END DESC, f.name
LIMIT $limit
"""

Q_FOOD_CATEGORY = """
MATCH (f:Food)-[r:BELONGS_TO]->(c:FoodCategory)
WHERE f.fdc_id IN $fdc_ids
RETURN f.fdc_id AS fdc_id, f.name AS food, c.name AS category, r.category_source AS category_source
"""

Q_CATEGORY_NAMES = "MATCH (c:FoodCategory) RETURN c.name AS name"

Q_CATEGORY_FOODS = """
MATCH (f:Food)-[r:BELONGS_TO]->(c:FoodCategory {name: $name})
WITH c, r, f ORDER BY f.name
WITH c, collect({fdc_id: f.fdc_id, food: f.name, category_source: r.category_source}) AS fs
RETURN size(fs) AS total, c.name AS category, fs[0..$limit] AS foods
"""

Q_GOAL_NUTRIENTS = """
MATCH (n:Nutrient)-[s:SUPPORTS]->(g:Goal)
WHERE g.key IN $goal_keys
RETURN g.name AS goal, g.key AS goal_key, n.name AS nutrient, n.key AS nutrient_key,
       s.basis AS basis, s.curated AS curated, s.source AS curation_source
ORDER BY g.name, n.sort_order
"""

# Multi-hop: Goal <-SUPPORTS- Nutrient <-CONTAINS- Food, top foods PER nutrient
# (amounts of different nutrients are not comparable, so ranking is within a nutrient).


Q_GOAL_FOODS = """
MATCH (n:Nutrient)-[s:SUPPORTS]->(g:Goal)
WHERE g.key IN $goal_keys
MATCH (f:Food)-[r:CONTAINS]->(n)
WHERE r.amount > 0
  AND NOT any(word IN [
    'baking powder',
    'rennin',
    'spices,',
    'protein isolate',
    'supplement',
    'fortified powder',
    'drink mix',
    'cottonseed',
    'whey',
    'babyfood',
    'baby food',
    'infant formula',
    'candy',
    'candies',
    'snack bar',
    'chocolate bar',
    'desserts,',
    'tablets',
    'sisymbrium'
  ] WHERE toLower(f.name) CONTAINS word)
WITH g, n, s, f, r,
     CASE
       WHEN toLower(f.name) CONTAINS 'dried' THEN 1
       WHEN toLower(f.name) CONTAINS 'powder' THEN 1
       WHEN toLower(f.name) CONTAINS 'oil' THEN 1
       WHEN toLower(f.name) CONTAINS 'concentrate' THEN 1
       WHEN toLower(f.name) CONTAINS 'flour' THEN 1
       ELSE 0
     END AS penalty
ORDER BY penalty ASC, r.amount DESC, f.name
WITH g, n, s,
     collect({
       fdc_id: f.fdc_id,
       food: f.name,
       amount: r.amount,
       unit: r.unit
     }) AS top
UNWIND top[0..$limit] AS t
RETURN g.name AS goal, g.key AS goal_key,
       n.name AS nutrient, n.key AS nutrient_key,
       t.food AS food, t.fdc_id AS fdc_id,
       t.amount AS amount, t.unit AS unit,
       s.basis AS basis, s.source AS curation_source
ORDER BY g.name, n.sort_order, t.amount DESC
"""

# Records that are ingredients, supplements or concentrates rather than foods
# people eat as-is. Ranked after everyday foods (never removed).
SPECIALTY_PRODUCT_PATTERN = re.compile(
    r"\b(powder|powdered|isolate|supplement|dried|dehydrated|extract|formula|concentrate|seasoning|spices?|"
    r"baking|leavening|candy|candies|infant|baby ?foods?|babyfood|protein bar|rennin|tablets?|drink mix|"
    r"whey|cottonseed|sisymbrium|gelatin|meal replacement|fortified|formulated|toddler|baby|snack bar|nutrition bar|"
    r"dry|not reconstituted|uncooked|unprepared)\b",
    re.I,
)


# Choosing one record to stand for "salmon" or "milk" in a comparison.
COMPARISON_CANDIDATES = 60
GROUP_WORDS = {"fish", "beverage", "cereal", "snack", "spice", "nut", "seed", "vegetable", "fruit",
               "game meat", "mollusk", "crustacean", "cheese", "pork", "lamb", "veal"}
PLAIN_FORM_PATTERN = re.compile(r"\b(raw|plain|whole|fresh|fluid)\b", re.I)
PREPARED_FORM_PATTERN = re.compile(
    r"\b(with|skin|breaded|batter|fried|canned|babyfood|liver|giblets|heart|gizzard|neck|back|wing|"
    r"stuffed|sauce|fast food|restaurant|frozen|prepared|mix|flavored|imitation|sheep|goat|buffalo|"
    r"human|nuggets|salad|sandwich|cake|souffle|bar|crackers|buttermilk|low sodium|smoked|cured)\b",
    re.I,
)


# ------------------------------------------------------------------ retriever
class GraphRetriever:
    """Holds one Neo4j driver. Create once, reuse (e.g. at FastAPI start-up)."""

    def __init__(self, driver=None, database: str | None = None):
        self._owns_driver = driver is None
        if driver is None:
            driver, settings = schema.get_driver()
            database = database or settings.database
        self._driver = driver
        self._database = database or "neo4j"
        self._category_cache: list[str] | None = None

    def close(self) -> None:
        if self._owns_driver:
            self._driver.close()

    # ---- data access (each is one Cypher query; overridden in offline tests) ----
    def _run(self, cypher: str, **params) -> list[dict]:
        records, _, _ = self._driver.execute_query(cypher, params, database_=self._database)
        return [r.data() for r in records]

    def category_names(self) -> list[str]:
        if self._category_cache is None:
            self._category_cache = [r["name"] for r in self._run(Q_CATEGORY_NAMES)]
        return self._category_cache

    def find_foods(self, tokens: list[str], limit: int):
        rows = self._run(Q_FIND_FOODS, patterns=food_patterns(tokens), limit=limit)
        return (rows[0]["total"], rows[0]["foods"]) if rows else (0, [])

    def food_nutrients(self, fdc_ids, nutrient_keys=None, include_zero=False):
        return self._run(Q_FOOD_NUTRIENTS, fdc_ids=list(fdc_ids), keys=nutrient_keys, include_zero=include_zero)

    def nutrient_foods(self, nutrient_key: str, limit: int, ascending=False):
        return self._run(Q_NUTRIENT_FOODS, key=nutrient_key, limit=limit, ascending=ascending)

    def food_categories(self, fdc_ids):
        return self._run(Q_FOOD_CATEGORY, fdc_ids=list(fdc_ids))

    def category_foods(self, category: str, limit: int):
        rows = self._run(Q_CATEGORY_FOODS, name=category, limit=limit)
        return (rows[0]["total"], rows[0]["foods"]) if rows else (0, [])

    def goal_nutrients(self, goal_keys):
        return self._run(Q_GOAL_NUTRIENTS, goal_keys=list(goal_keys))

    def goal_foods(self, goal_keys, per_nutrient_limit: int):
        return self._run(Q_GOAL_FOODS, goal_keys=list(goal_keys), limit=per_nutrient_limit)

    # ---- query understanding ----
    def _extract_category_names(self, text: str):
        found = []
        names = set(self.category_names())
        original = text
        for name in sorted(names, key=len, reverse=True):
            variants = {_norm(name)}
            if name.lower().endswith(" products"):
                variants.add(_norm(name[: -len(" products")]))
            for v in variants:
                pat = re.compile(rf"(?<![a-z0-9]){re.escape(v)}(?![a-z0-9])")
                if v and pat.search(text):
                    found.append(name)
                    text = pat.sub(" ", text)
                    break
        for alias in sorted(CATEGORY_ALIASES, key=len, reverse=True):
            name = CATEGORY_ALIASES[alias]
            pat = re.compile(rf"(?<![a-z0-9]){re.escape(alias)}(?![a-z0-9])")
            if name in names and pat.search(original):
                if name not in found:
                    found.append(name)
                text = pat.sub(" ", text)
        return " ".join(text.split()), found

    # ---- public entry point ----
    def retrieve(self, query: str, *, max_foods: int = 3, limit: int = 10) -> dict:
        """max_foods: how many matching foods to expand for food questions.
        limit: max rows for ranked lists (nutrient->foods, category->foods, per-nutrient in goal->foods)."""
        out = {"query": query, "intent": "unknown", "confidence": "none",
               "entities": {"food_term": None, "foods": [], "nutrients": [], "goals": [], "categories": []},
               "results": [], "notes": []}
        if not isinstance(query, str) or not query.strip():
            out["notes"].append("Empty query.")
            return out

        limit = requested_limit(query, limit)
        self._ranking_limit = limit

        text = _norm(query)
        if re.search(r"\b(why is|why are|difference between|explain)\b", text) or re.fullmatch(
            r"(?:what is )?(?:dietary )?(?:protein|carbohydrates?|carbs|fiber|fibre|fat|calories|vitamins?|minerals?)",
            text,
        ):
            out["intent"] = "general_explanation"
            out["notes"].append("The USDA food records contain nutrient measurements, not general nutrition explanations.")
            return out
        text, goals = _extract_aliases(text, GOAL_ALIASES)
        text, nutrients = _extract_aliases(text, NUTRIENT_ALIASES)
        # Comparisons require exact, named-food lookups. Resolve each side
        # independently so semantic retrieval cannot substitute other foods.
        comparison = bool(re.search(r"\b(compare|comparison|versus|vs)\b|which (?:contains|has) more", _norm(query)))
        if comparison:
            return self._comparison(out, query, nutrients)
        # Category names are only matched for explicit "foods in the X category" questions;
        # otherwise a category called e.g. "Salmon" would swallow the food word in
        # "what category does salmon belong to?".
        cats: list[str] = []
        if set(text.split()) & CATEGORY_WORDS and set(text.split()) & FOOD_WORDS:
            text, cats = self._extract_category_names(text)
        words = text.split()
        wordset = set(words)
        food_tokens = [w for w in words if w not in STOPWORDS and not w.isdigit()]
        food_term = " ".join(food_tokens) or None
        out["entities"].update(food_term=food_term, nutrients=nutrients, goals=goals, categories=cats)

        # ---- intent selection (first match wins) ----
        if goals:
            if wordset & FOOD_WORDS:
                return self._goal_foods(out, goals, limit)
            return self._goal_nutrients(out, goals)
        if nutrients:
            if food_tokens:
                return self._food_nutrients(out, food_tokens, nutrients, max_foods, "food_nutrient_amount")
            return self._nutrient_foods(out, nutrients, limit)
        if cats and not food_tokens:
            return self._category_foods(out, cats, limit)
        if food_tokens and wordset & CATEGORY_WORDS:
            return self._food_category(out, food_tokens, max_foods)
        if food_tokens and wordset & NUTRIENT_LIST_WORDS:
            return self._food_nutrients(out, food_tokens, None, max_foods, "food_nutrients")

        out["notes"].append("The question did not map to any supported graph query "
                            "(food->nutrients, nutrient->foods, food->category, goal->nutrients, goal->foods).")
        return out

    def _comparison(self, out, query, nutrient_keys):
        out["intent"] = "food_comparison"
        text = query.lower()
        for alias in sorted(NUTRIENT_ALIASES, key=len, reverse=True):
            text = re.sub(rf"(?<![a-z0-9]){re.escape(alias)}(?:s|es)?(?![a-z0-9])", " ", text)
        phrases = [p.strip() for p in re.split(r"\s*(?:,|\band\b|\bor\b|\bvs\b|\bversus\b)\s*", text) if p.strip()]
        stop = STOPWORDS | {"protein", "foods", "food", "nutritionally"}
        phrases = [" ".join(w for w in _norm(phrase).split() if w not in stop and not w.isdigit()) for phrase in phrases]
        phrases = [p for p in phrases if p]
        if len(phrases) < 2:
            out["notes"].append("Name at least two foods to compare.")
            return out
        keys = nutrient_keys or ["calories", "protein", "carbohydrates", "fat", "fiber"]
        foods = []
        for phrase in phrases[:5]:
            total, matches = self.find_foods(phrase.split(), COMPARISON_CANDIDATES)
            if not matches:
                out["notes"].append(f"No food in the graph matches '{phrase}'.")
                continue
            selected = self._representative_food(phrase, matches, keys)
            foods.append({**selected, "query_term": phrase, "match_count": total})
            if total > 1:
                out["notes"].append(f"'{phrase}' matches multiple USDA foods; using '{selected['name']}'.")
        out["entities"]["foods"] = foods
        if len(foods) < 2:
            return self._finish(out)
        rows = self.food_nutrients([f["fdc_id"] for f in foods], keys, include_zero=True)
        order = {f["fdc_id"]: i for i, f in enumerate(foods)}
        rows.sort(key=lambda r: (order[r["fdc_id"]], r["nutrient_key"]))
        out["results"] = [{**r, "relationship": "CONTAINS"} for r in rows]
        out["entities"]["nutrients"] = keys
        if not rows:
            out["notes"].append("No shared nutrient values are recorded for these foods.")
        out["notes"].append("USDA nutrient values are reported per 100 g; missing values are unavailable, not zero.")
        return self._finish(out)

    def _representative_food(self, phrase, candidates, keys):
        """Pick the record that best stands for a plain food name in a comparison:
        values recorded for the compared nutrients, not a specialised product,
        the name itself rather than a dish containing it, a plain/raw form,
        then the shortest name."""
        coverage = {}
        for row in self.food_nutrients([c["fdc_id"] for c in candidates], keys, include_zero=True):
            coverage[row["fdc_id"]] = coverage.get(row["fdc_id"], 0) + 1
        term = " ".join(_singular(w) for w in _norm(phrase).split())

        def position(name):
            chunks = [" ".join(_singular(w) for w in _norm(c).split()) for c in name.split(",")]
            if chunks and chunks[0] == term:
                # "Milk, buttermilk, ..." is buttermilk, not plain milk.
                if len(chunks) > 1 and term in chunks[1] and chunks[1] != term:
                    return 1
                return 0
            if len(chunks) > 1 and chunks[1] == term:
                return 0 if chunks[0] in GROUP_WORDS else 1
            return 2

        def score(food):
            name = food["name"].lower()
            return (
                -coverage.get(food["fdc_id"], 0),
                bool(SPECIALTY_PRODUCT_PATTERN.search(name)),
                position(name),
                -len(PLAIN_FORM_PATTERN.findall(name)),
                len(PREPARED_FORM_PATTERN.findall(name)),
                len(name),
            )

        return min(candidates, key=score)

    # ---- intent handlers ----
    def _resolve_foods(self, out, tokens, max_foods):
        total, foods = self.find_foods(tokens, max_foods)
        out["entities"]["foods"] = foods
        if total == 0:
            out["notes"].append(f"No food in the graph matches '{' '.join(tokens)}'.")
        elif total > len(foods):
            out["notes"].append(f"{total} foods match '{' '.join(tokens)}'; showing the best {len(foods)}.")
        return total, foods

    def _finish(self, out, total_matches=None, shown=None):
        if not out["results"]:
            out["confidence"] = "none"
        elif total_matches is not None and shown is not None and total_matches > shown:
            out["confidence"] = "low"
        else:
            out["confidence"] = "high"
        return out

    def _food_nutrients(self, out, tokens, nutrient_keys, max_foods, intent):
        out["intent"] = intent
        total, foods = self._resolve_foods(out, tokens, max_foods)
        asks_for_foods = bool(set(_norm(out["query"]).split()) & FOOD_WORDS)
        if not foods and nutrient_keys and asks_for_foods:
            # "foods for iron deficiency": the question asks for foods and the
            # leftover words are not a food, so answer the nutrient question.
            # "protein in unicorn steak" names a food and still returns nothing.
            out["notes"] = [n for n in out["notes"] if not n.startswith("No food in the graph matches")]
            out["notes"].append(f"No food is named '{' '.join(tokens)}'; ranking foods by nutrient instead.")
            out["entities"]["food_term"] = None
            return self._nutrient_foods(out, nutrient_keys, self._ranking_limit)
        if not foods:
            return out
        rows = self.food_nutrients([f["fdc_id"] for f in foods], nutrient_keys)
        order = {f["fdc_id"]: i for i, f in enumerate(foods)}
        rows.sort(key=lambda r: order[r["fdc_id"]])  # stable: keeps nutrient order within a food
        out["results"] = [{**r, "relationship": "CONTAINS"} for r in rows]
        if nutrient_keys and not rows:
            out["notes"].append("The matching foods have no recorded value for that nutrient.")
        return self._finish(out, total, len(foods))

    def _nutrient_foods(self, out, nutrient_keys, limit):
        out["intent"] = "nutrient_foods"
        query_text = _norm(out["query"])
        specialized_requested = bool(re.search(
            r"\b(powders?|isolates?|supplements?|dried|extracts?|formula|concentrates?|any products?|all products?|including supplements)\b",
            query_text))
        # Everyday foods first unless the user asks for specialised products:
        # per-100 g rankings are otherwise dominated by powders, tablets and
        # isolates. Specialised records are kept after the everyday ones.
        recommend = not specialized_requested
        specialty_pattern = SPECIALTY_PRODUCT_PATTERN
        low_keys = {
            key for alias, key in NUTRIENT_ALIASES.items()
            if re.search(rf"\blow\s+(?:in\s+)?{re.escape(alias)}\b", query_text)
        }
        combined = len(nutrient_keys) > 1 and bool(re.search(r"\b(both|and)\b", query_text))
        if combined:
            ranked = {key: self.nutrient_foods(key, 50000, ascending=key in low_keys) for key in nutrient_keys}
            by_food = {key: {r["fdc_id"]: r for r in rows} for key, rows in ranked.items()}
            common_ids = set.intersection(*(set(rows) for rows in by_food.values())) if by_food else set()
            # Favor balanced records across requested nutrients rather than adding unlike units.
            maxima = {key: max((r["amount"] for r in values.values()), default=0) for key, values in by_food.items()}
            scores = {food_id: sum(
                (1 - by_food[key][food_id]["amount"] / maxima[key]) if key in low_keys and maxima[key]
                else (by_food[key][food_id]["amount"] / maxima[key] if maxima[key] else 0)
                for key in nutrient_keys
            ) for food_id in common_ids}
            food_names = {food_id: by_food[nutrient_keys[0]][food_id]["food"] for food_id in common_ids}
            ordered_ids = sorted(common_ids, key=lambda food_id: (-scores[food_id], food_names.get(food_id, "")))
            if recommend:
                special = {food_id for food_id in ordered_ids if specialty_pattern.search(food_names.get(food_id, ""))}
                ordered_ids = ([i for i in ordered_ids if i not in special] + [i for i in ordered_ids if i in special])[:limit]
            else:
                ordered_ids = ordered_ids[:limit]
            out["results"] = [
                {**by_food[key][food_id], "relationship": "CONTAINS"}
                for food_id in ordered_ids for key in nutrient_keys
            ]
            out["notes"].append("Foods must have recorded positive values for every requested nutrient; results are ordered by balanced normalized values, not by adding unlike units.")
            return self._finish(out)
        for key in nutrient_keys:
            candidates = self.nutrient_foods(key, 50000 if recommend else limit, ascending=key in low_keys)
            if recommend:
                is_special = [bool(specialty_pattern.search(r.get("food", ""))) for r in candidates]
                ordinary = [r for r, special in zip(candidates, is_special) if not special]
                candidates = (ordinary + [r for r, special in zip(candidates, is_special) if special])[:limit]
            out["results"].extend({**r, "relationship": "CONTAINS"} for r in candidates[:limit])
        if recommend:
            out["notes"].append("Recommendations prioritize common food forms, then nutrient amount; specialized and concentrated products are retained when fewer common records are available.")
        else:
            out["notes"].append("Ranked by nutrient amount per 100 g across USDA foods in the graph.")
        return self._finish(out)

    def _food_category(self, out, tokens, max_foods):
        out["intent"] = "food_category"
        total, foods = self._resolve_foods(out, tokens, max_foods)
        if not foods:
            return out
        rows = self.food_categories([f["fdc_id"] for f in foods])
        # Prefer USDA categories: name-prefix guesses are shown only when the
        # matched foods have nothing better.
        if any(r.get("category_source") != "derived_name_prefix" for r in rows):
            rows = [r for r in rows if r.get("category_source") != "derived_name_prefix"]
        order = {f["fdc_id"]: i for i, f in enumerate(foods)}
        rows.sort(key=lambda r: order[r["fdc_id"]])
        out["results"] = [{**r, "relationship": "BELONGS_TO"} for r in rows]
        return self._finish(out, total, len(foods))

    def _category_foods(self, out, cats, limit):
        out["intent"] = "category_foods"
        for cat in cats:
            total, foods = self.category_foods(cat, limit)
            out["results"].extend({"category": cat, **f, "relationship": "BELONGS_TO"} for f in foods)
            if total > len(foods):
                out["notes"].append(f"'{cat}' has {total} foods; showing the first {len(foods)} alphabetically.")
        return self._finish(out)

    def _goal_nutrients(self, out, goals):
        out["intent"] = "goal_nutrients"
        rows = self.goal_nutrients(goals)
        out["results"] = [{**r, "relationship": "SUPPORTS"} for r in rows]
        out["notes"].append("Nutrient->goal links are manually curated, not USDA data.")
        return self._finish(out)

    def _goal_foods(self, out, goals, limit):
        out["intent"] = "goal_foods"
        per = max(1, min(limit, 5))
        rows = self.goal_foods(goals, per)
        out["results"] = [{**r, "relationship": "Food-CONTAINS->Nutrient-SUPPORTS->Goal"} for r in rows]
        out["notes"].append(f"Top {per} foods per supporting nutrient, ranked by amount per 100 g. "
                            "Nutrient->goal links are manually curated, not USDA data.")
        return self._finish(out)


# ------------------------------------------------------------------ helpers
def format_for_llm(result: dict, max_rows: int = 25) -> str:
    """Compact plain-text rendering of a result, for pasting into an LLM prompt
    next to the RAG context."""
    rows = result.get("results") or []
    if not rows:
        return ""

    def amount(r):
        value = r.get("amount")
        text = f"{value:g}" if isinstance(value, (int, float)) else str(value)
        return " ".join(f"{text} {r.get('unit') or ''} {r.get('nutrient') or ''}".split())

    lines = [f"[Knowledge graph | {result.get('intent', 'unknown')}]"]
    for r in rows[:max_rows]:
        rel = r.get("relationship")
        if rel == "SUPPORTS":
            lines.append(f"- {r.get('nutrient')} supports {r.get('goal')} (curated: {r.get('basis')})")
        elif rel == "BELONGS_TO" and "category" in r:
            lines.append(f"- {r.get('food', '')} belongs to category '{r['category']}'".replace("-  ", "- "))
        elif "goal" in r:
            lines.append(f"- {r.get('food')}: {amount(r)} per 100 g (supports {r['goal']}; curated link)")
        else:
            lines.append(f"- {r.get('food')}: {amount(r)} per 100 g (USDA)")
    if len(rows) > max_rows:
        lines.append(f"- ... {len(rows) - max_rows} more rows not shown")
    return "\n".join(lines)


class GraphUnavailable(RuntimeError):
    """Neo4j could not be reached recently; retrieval is skipped until the retry delay passes."""


# After a failed connection, wait this long before trying again, so a missing
# or stopped Neo4j does not add a connection timeout to every request.
CONNECT_RETRY_SECONDS = 30

_default: GraphRetriever | None = None
_default_lock = threading.Lock()
_last_connect_failure: float | None = None


def get_graph_retriever() -> GraphRetriever:
    """Return the shared retriever, connecting on first use (thread-safe)."""
    global _default, _last_connect_failure
    if _default is not None:
        return _default
    with _default_lock:
        if _default is not None:
            return _default
        if _last_connect_failure is not None and time.monotonic() - _last_connect_failure < CONNECT_RETRY_SECONDS:
            raise GraphUnavailable("Neo4j was unreachable recently; skipping graph retrieval.")
        try:
            _default = GraphRetriever()
        except Exception as exc:
            _last_connect_failure = time.monotonic()
            log.warning("Neo4j connection failed (%s); retrying in %ss", type(exc).__name__, CONNECT_RETRY_SECONDS)
            raise GraphUnavailable("Neo4j is not available.") from exc
        _last_connect_failure = None
        return _default


def retrieve_from_graph(query: str, **kwargs) -> dict:
    """Module-level convenience. Lazily opens one shared connection."""
    return get_graph_retriever().retrieve(query, **kwargs)


def close_graph() -> None:
    global _default, _last_connect_failure
    with _default_lock:
        if _default is not None:
            _default.close()
            _default = None
        _last_connect_failure = None


if __name__ == "__main__":
    q = " ".join(sys.argv[1:]) or "What nutrients does salmon contain?"
    try:
        print(json.dumps(retrieve_from_graph(q), indent=2, ensure_ascii=False))
    finally:
        close_graph()
