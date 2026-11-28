"""
Export a small, real slice of the knowledge graph for the website's hero.

    python -m graph.export_site_graph

Writes frontend/public/data/knowledge-graph.json: everyday foods, all 25
nutrients, the 6 curated goals, the 11 SUPPORTS links, and for each food a
CONTAINS link to the 3 nutrients it ranks highest in (percentile among all
13,694 foods), with the USDA amount per 100 g. Reads the same CSV the graph
builder uses, so no Neo4j connection is needed.
"""
from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

from . import schema
from .seed_knowledge import GOALS, SUPPORTS

OUT = schema.PROJECT_ROOT / "frontend" / "public" / "data" / "knowledge-graph.json"
LINKS_PER_FOOD = 3
SKIP_FOR_LINKS = {"calories", "trans_fat", "monounsaturated_fat", "polyunsaturated_fat", "saturated_fat", "cholesterol", "sodium"}

FOODS = [  # (USDA name or prefix, short display label)
    ("Spinach, raw", "Spinach"), ("Broccoli, raw", "Broccoli"), ("Kale, raw", "Kale"), ("Carrots, raw", "Carrots"),
    ("Tomatoes, red, ripe, raw, year round average", "Tomatoes"), ("Bananas, raw", "Bananas"),
    ("Oranges, raw, all commercial varieties", "Oranges"), ("Apples, raw, with skin", "Apples"),
    ("Avocados, raw, all commercial varieties", "Avocado"), ("Strawberries, raw", "Strawberries"),
    ("Blueberries, raw", "Blueberries"), ("Lentils, raw", "Lentils"),
    ("Chickpeas (garbanzo beans, bengal gram), mature seeds, raw", "Chickpeas"),
    ("Beans, black, mature seeds, raw", "Black beans"), ("Tofu, raw, firm, prepared with calcium sulfate", "Tofu"),
    ("Egg, whole, raw, fresh", "Eggs"), ("Milk, whole, 3.25% milkfat, with added vitamin D", "Milk"),
    ("Yogurt, plain, whole milk", "Yogurt"), ("Cheese, parmesan, hard", "Parmesan"), ("Cheese, cheddar", "Cheddar"),
    ("Fish, salmon, raw", "Salmon"), ("Fish, tuna, light, canned in water, drained solids", "Tuna"),
    ("Mollusks, clam, mixed species, raw", "Clams"), ("Chicken, ground, raw", "Chicken"),
    ("Beef, variety meats and by-products, liver, raw", "Beef liver"), ("Beef, grass-fed, ground, raw", "Beef"),
    ("Oats, raw", "Oats"), ("Rice, brown, long-grain, raw", "Brown rice"), ("Quinoa, uncooked", "Quinoa"),
    ("Bread, whole-wheat, commercially prepared", "Whole-wheat bread"), ("Almonds, unroasted", "Almonds"),
    ("Seeds, pumpkin and squash seed kernels, dried", "Pumpkin seeds"), ("Seeds, chia seeds, dried", "Chia seeds"),
    ("Peanut butter, smooth style, without salt", "Peanut butter"), ("Sweet potato, raw, unprepared", "Sweet potato"),
    ("Potatoes, flesh and skin, raw", "Potatoes"), ("Mushrooms, white, raw", "Mushrooms"),
    ("Peppers, sweet, red, raw", "Red peppers"), ("Garlic, raw", "Garlic"), ("Dark chocolate", "Dark chocolate"),
]


def find(df: pd.DataFrame, name: str):
    exact = df[df.food_name == name]
    if len(exact):
        return exact.iloc[0]
    starts = df[df.food_name.str.startswith(name)]
    return starts.sort_values("food_name", key=lambda s: s.str.len()).iloc[0] if len(starts) else None


def main() -> None:
    df = pd.read_csv(schema.DEFAULT_CSV)
    columns = {n.key: n.column for n in schema.NUTRIENTS}
    pct = {k: df[c].rank(pct=True) for k, c in columns.items()}

    nodes, links = [], []
    short_goal = {"muscle_growth": "Muscle growth", "bone_health": "Bone health", "digestive_health": "Digestion",
                  "red_blood_cell_formation": "Red blood cells", "immune_function": "Immunity",
                  "muscle_heart_function": "Muscle & heart"}
    for g in GOALS:
        nodes.append({"id": f"goal:{g[0]}", "type": "goal", "label": short_goal.get(g[0], g[1]), "name": g[1], "detail": g[2]})
    for n in schema.NUTRIENTS:
        nodes.append({"id": f"nutrient:{n.key}", "type": "nutrient", "label": n.name, "unit": n.unit})
    for nutrient, goal, basis in SUPPORTS:
        links.append({"source": f"nutrient:{nutrient}", "target": f"goal:{goal}", "type": "SUPPORTS", "basis": basis})

    used = set()
    for name, label in FOODS:
        row = find(df, name)
        if row is None or int(row.fdc_id) in used:
            continue
        used.add(int(row.fdc_id))
        idx = row.name
        ranked = sorted(
            (k for k in columns if k not in SKIP_FOR_LINKS and pd.notna(row[columns[k]]) and row[columns[k]] > 0),
            key=lambda k: -pct[k][idx],
        )[:LINKS_PER_FOOD]
        values = {k: float(row[columns[k]]) for k in columns if pd.notna(row[columns[k]])}
        nodes.append({"id": f"food:{int(row.fdc_id)}", "type": "food", "label": label, "name": row.food_name,
                      "fdc_id": int(row.fdc_id), "data_type": row.data_type,
                      "values": {k: round(v, 2) for k, v in values.items()}})
        for k in ranked:
            links.append({"source": f"food:{int(row.fdc_id)}", "target": f"nutrient:{k}", "type": "CONTAINS",
                          "amount": round(float(row[columns[k]]), 2), "unit": schema.NUTRIENT_BY_KEY[k].unit,
                          "percentile": round(float(pct[k][idx]) * 100)})

    # Keep only nutrients that something connects to, so the picture has no orphans.
    linked = {l["source"] for l in links} | {l["target"] for l in links}
    nodes = [n for n in nodes if n["type"] != "nutrient" or n["id"] in linked]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"source": "USDA FoodData Central via NutriX knowledge graph; amounts per 100 g",
                               "nodes": nodes, "links": links}, indent=1), encoding="utf-8")
    counts = {t: sum(n["type"] == t for n in nodes) for t in ("food", "nutrient", "goal")}
    print(f"Wrote {OUT}: {counts}, {len(links)} links")


if __name__ == "__main__":
    main()
