"""
Decide which FoodCategory each food belongs to.

food_nutrition_clean.csv has NO category column, so categories come from the
raw USDA tables, in this order of trust:

  1. usda_food_category : food.csv.food_category_id -> food_category.csv
                          (SR Legacy / Foundation foods; only if food.csv is present)
  2. usda_sr_food_group : sr_legacy_food.csv NDB_number -> USDA SR food group.
                          SR Legacy NDB numbers start with their food-group code
                          (01xxx Dairy and Egg Products, 15xxx Finfish and
                          Shellfish Products, ...). Prefixes that USDA used for
                          mixed groups (42xxx, 43xxx, ...) are not mapped.
  3. usda_wweia         : survey_fndds_food.csv -> wweia_food_category.csv
                          (FNDDS survey foods)
  4. derived_name_prefix: first comma-separated chunk of the food name
                          ("Fish, salmon, raw" -> "Fish"). A heuristic, used only
                          when 1-3 give nothing. Always labelled as such.

Every BELONGS_TO relationship stores its `category_source`, so the retriever
(and your demo) can always say where a category came from.

Column names in the raw tables are looked up defensively; if a raw file is
missing or shaped differently, that step is skipped (with a warning) and the
next step takes over. Run `python -m graph.graph_builder --inspect-categories`
to see exactly what you got before building the graph.
"""
from __future__ import annotations

import logging
from collections import Counter
from pathlib import Path

import pandas as pd

log = logging.getLogger(__name__)

SRC_FOOD_CATEGORY = "usda_food_category"
SRC_SR_GROUP = "usda_sr_food_group"
SRC_WWEIA = "usda_wweia"

# USDA SR Legacy food groups, keyed by the leading digits of the NDB number.
# 01-36 are USDA's FdGrp codes; 23/27/28/31/32/33 are prefixes later SR
# releases used for additional foods of an existing group.
SR_FOOD_GROUPS = {
    1: "Dairy and Egg Products", 2: "Spices and Herbs", 3: "Baby Foods", 4: "Fats and Oils",
    5: "Poultry Products", 6: "Soups, Sauces, and Gravies", 7: "Sausages and Luncheon Meats",
    8: "Breakfast Cereals", 9: "Fruits and Fruit Juices", 10: "Pork Products",
    11: "Vegetables and Vegetable Products", 12: "Nut and Seed Products", 13: "Beef Products",
    14: "Beverages", 15: "Finfish and Shellfish Products", 16: "Legumes and Legume Products",
    17: "Lamb, Veal, and Game Products", 18: "Baked Products", 19: "Sweets",
    20: "Cereal Grains and Pasta", 21: "Fast Foods", 22: "Meals, Entrees, and Side Dishes",
    25: "Snacks", 35: "American Indian/Alaska Native Foods", 36: "Restaurant Foods",
    23: "Beef Products", 27: "Soups, Sauces, and Gravies", 28: "Baked Products",
    31: "Vegetables and Vegetable Products", 32: "Meals, Entrees, and Side Dishes", 33: "Baby Foods",
}
SRC_NAME_PREFIX = "derived_name_prefix"


def _find_col(columns, *needles):
    """First column whose lowercase name contains any needle (in needle order)."""
    for needle in needles:
        for c in columns:
            if needle in c.lower():
                return c
    return None


def _read(path: Path, usecols=None) -> pd.DataFrame:
    return pd.read_csv(path, dtype=str, keep_default_na=False, usecols=usecols)


def _usda_food_categories(raw_dir: Path, wanted: set[str]) -> dict[int, str]:
    food_p, cat_p = raw_dir / "food.csv", raw_dir / "food_category.csv"
    if not (food_p.exists() and cat_p.exists()):
        log.warning("food.csv / food_category.csv not found in %s - skipping USDA categories", raw_dir)
        return {}
    food = _read(food_p, usecols=lambda c: c in ("fdc_id", "food_category_id"))
    if "food_category_id" not in food.columns:
        log.warning("food.csv has no food_category_id column - skipping")
        return {}
    cats = _read(cat_p)
    desc = _find_col(cats.columns, "description", "name")
    if desc is None:
        log.warning("food_category.csv has no description column - skipping")
        return {}
    by_id = dict(zip(cats["id"], cats[desc])) if "id" in cats.columns else {}
    by_code = dict(zip(cats["code"], cats[desc])) if "code" in cats.columns else {}

    out = {}
    for fdc_id, raw in zip(food["fdc_id"], food["food_category_id"]):
        if fdc_id not in wanted or not raw.strip():
            continue
        v = raw.strip()
        if v in by_id:
            out[int(fdc_id)] = by_id[v]
        elif v in by_code:
            out[int(fdc_id)] = by_code[v]
        elif not v.isdigit():          # some releases store the category text directly
            out[int(fdc_id)] = v
    return out


def _sr_food_groups(raw_dir: Path, wanted: set[str]) -> dict[int, str]:
    sr_p = raw_dir / "sr_legacy_food.csv"
    if not sr_p.exists():
        log.warning("sr_legacy_food.csv not found in %s - skipping SR food groups", raw_dir)
        return {}
    sr = _read(sr_p)
    ndb_col = _find_col(sr.columns, "ndb")
    if ndb_col is None or "fdc_id" not in sr.columns:
        log.warning("sr_legacy_food.csv has no NDB_number column - skipping")
        return {}
    out = {}
    for fdc_id, ndb in zip(sr["fdc_id"], sr[ndb_col]):
        ndb = ndb.strip()
        if fdc_id not in wanted or not ndb.isdigit():
            continue
        group = SR_FOOD_GROUPS.get(int(ndb) // 1000)
        if group:
            out[int(fdc_id)] = group
    return out


def _wweia_categories(raw_dir: Path, wanted: set[str]) -> dict[int, str]:
    sv_p, w_p = raw_dir / "survey_fndds_food.csv", raw_dir / "wweia_food_category.csv"
    if not (sv_p.exists() and w_p.exists()):
        log.warning("survey_fndds_food.csv / wweia_food_category.csv not found - skipping WWEIA categories")
        return {}
    sv, w = _read(sv_p), _read(w_p)
    sv_col = _find_col(sv.columns, "wweia")
    w_desc = _find_col(w.columns, "description")
    # The code column is "wweia_food_category" in the USDA download (or
    # "..._code"/"id" in other releases): the first non-description column.
    w_id = _find_col([c for c in w.columns if c != w_desc], "code", "id", "wweia")
    if not (sv_col and w_id and w_desc and "fdc_id" in sv.columns):
        log.warning("Unexpected WWEIA table layout (%s / %s) - skipping", list(sv.columns), list(w.columns))
        return {}
    lookup = dict(zip(w[w_id], w[w_desc]))
    out = {}
    for fdc_id, code in zip(sv["fdc_id"], sv[sv_col]):
        if fdc_id in wanted and code in lookup:
            out[int(fdc_id)] = lookup[code]
    return out


def name_prefix_category(food_name: str) -> str:
    return food_name.split(",")[0].strip().title() or "Uncategorized"


def resolve_categories(df: pd.DataFrame, raw_dir: Path, fallback: str = "name-prefix") -> dict[int, tuple[str, str]]:
    """Return {fdc_id: (category_name, category_source)} for every food in df.

    fallback = "name-prefix" -> unresolved foods get a heuristic category
               "none"        -> unresolved foods get no category at all
    """
    wanted = {str(i) for i in df["fdc_id"]}
    result: dict[int, tuple[str, str]] = {}
    for fdc_id, cat in _usda_food_categories(raw_dir, wanted).items():
        result[fdc_id] = (cat, SRC_FOOD_CATEGORY)
    for fdc_id, cat in _sr_food_groups(raw_dir, wanted).items():
        result.setdefault(fdc_id, (cat, SRC_SR_GROUP))
    for fdc_id, cat in _wweia_categories(raw_dir, wanted).items():
        result.setdefault(fdc_id, (cat, SRC_WWEIA))
    if fallback == "name-prefix":
        for fdc_id, name in zip(df["fdc_id"], df["food_name"]):
            result.setdefault(int(fdc_id), (name_prefix_category(name), SRC_NAME_PREFIX))
    return result


def coverage_report(df: pd.DataFrame, mapping: dict[int, tuple[str, str]]) -> str:
    lines = [f"Foods: {len(df)}   with a category: {len(mapping)}   without: {len(df) - len(mapping)}", ""]
    by_dt = Counter()
    for fdc_id, dt in zip(df["fdc_id"], df["data_type"]):
        src = mapping.get(int(fdc_id), (None, "NONE"))[1]
        by_dt[(dt, src)] += 1
    lines.append("data_type x category_source")
    for (dt, src), n in sorted(by_dt.items()):
        lines.append(f"  {dt:<20} {src:<22} {n}")
    cats = Counter(c for c, _ in mapping.values())
    lines += ["", f"Distinct categories: {len(cats)}", "Top 15:"]
    lines += [f"  {n:>5}  {c}" for c, n in cats.most_common(15)]
    return "\n".join(lines)
