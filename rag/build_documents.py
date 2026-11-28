"""
Regenerate data/rag_documents/*.txt from data/raw/food_nutrition_clean.csv.

One text document per food, in the exact format the vector database was built
from. Missing (NaN) nutrient values are left out; a section with no values is
left out entirely.

    python -m rag.build_documents            # write documents
    python -m rag.build_documents --check    # compare with existing files, write nothing

Run from the project root. After regenerating documents, rebuild the vector
database with `python -m rag.create_vector_db`.
"""
from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_CSV = PROJECT_ROOT / "data" / "raw" / "food_nutrition_clean.csv"
DEFAULT_OUT = PROJECT_ROOT / "data" / "rag_documents"

# (section title, [(label, csv column, unit), ...]) in document order.
SECTIONS = [
    ("Macronutrients", [
        ("Calories", "calories_kcal", "kcal"),
        ("Protein", "protein_g", "g"),
        ("Carbohydrates", "carbohydrates_g", "g"),
        ("Fat", "fat_g", "g"),
        ("Fiber", "fiber_g", "g"),
        ("Sugar", "sugar_g", "g"),
    ]),
    ("Fats", [
        ("Saturated fat", "saturated_fat_g", "g"),
        ("Monounsaturated fat", "monounsaturated_fat_g", "g"),
        ("Polyunsaturated fat", "polyunsaturated_fat_g", "g"),
        ("Trans fat", "trans_fat_g", "g"),
        ("Cholesterol", "cholesterol_mg", "mg"),
    ]),
    ("Minerals", [
        ("Sodium", "sodium_mg", "mg"),
        ("Potassium", "potassium_mg", "mg"),
        ("Calcium", "calcium_mg", "mg"),
        ("Iron", "iron_mg", "mg"),
        ("Magnesium", "magnesium_mg", "mg"),
        ("Zinc", "zinc_mg", "mg"),
    ]),
    ("Vitamins", [
        ("Vitamin A", "vitamin_a_ug", "µg"),
        ("Vitamin C", "vitamin_c_mg", "mg"),
        ("Vitamin D", "vitamin_d_ug", "µg"),
        ("Vitamin E", "vitamin_e_mg", "mg"),
        ("Vitamin K", "vitamin_k_ug", "µg"),
        ("Vitamin B6", "vitamin_b6_mg", "mg"),
        ("Vitamin B12", "vitamin_b12_ug", "µg"),
        ("Folate", "folate_ug", "µg"),
    ]),
]


def _fmt(value: float) -> str:
    """Six significant figures, no trailing zeros: 307.0 -> '307', 3.546875 -> '3.54688'."""
    return f"{float(value):g}"


def build_document(row) -> str:
    lines = [
        f"Food: {row['food_name']}",
        f"Food ID: {int(row['fdc_id'])}",
        f"Food Type: {row['data_type']}",
        f"Source: {row.get('source') or 'USDA FoodData Central'}",
    ]
    for title, fields in SECTIONS:
        body = []
        for label, column, unit in fields:
            value = row.get(column)
            if value is None or (isinstance(value, float) and math.isnan(value)):
                continue
            body.append(f"{label}: {_fmt(value)} {unit}")
        if body:
            lines += ["", f"{title}:", *body]
    return "\n".join(lines) + "\n"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--csv", type=Path, default=DEFAULT_CSV)
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    ap.add_argument("--check", action="store_true", help="report differences with existing files; write nothing")
    args = ap.parse_args(argv)

    import pandas as pd  # only needed here; keeps SECTIONS importable without pandas

    df = pd.read_csv(args.csv)
    args.out.mkdir(parents=True, exist_ok=True)
    differing = missing = 0
    for row in df.to_dict("records"):
        path = args.out / f"{int(row['fdc_id'])}.txt"
        text = build_document(row)
        if args.check:
            if not path.exists():
                missing += 1
            elif path.read_text(encoding="utf-8") != text:
                differing += 1
                if differing <= 5:
                    print(f"differs: {path.name}")
        else:
            path.write_text(text, encoding="utf-8")

    if args.check:
        print(f"{len(df)} foods checked: {missing} missing, {differing} differ")
        return 1 if (missing or differing) else 0
    print(f"Wrote {len(df)} documents to {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
