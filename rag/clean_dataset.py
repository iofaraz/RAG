"""
Produce data/raw/food_nutrition_clean.csv from data/raw/food_nutrition.csv.

The only correction needed for this dataset: USDA computes carbohydrate "by
difference", which yields a few small negative values (e.g. -0.47 g). Amounts
cannot be negative, so every negative nutrient value is set to 0.

    python -m rag.clean_dataset            # write the clean CSV
    python -m rag.clean_dataset --check    # compare with the existing clean CSV
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

RAW = Path(__file__).resolve().parents[1] / "data" / "raw"
NUTRIENT_COLUMN = re.compile(r"_(g|mg|ug|kcal)$")


def clean(df):
    df = df.copy()
    columns = [c for c in df.columns if NUTRIENT_COLUMN.search(c)]
    negatives = int((df[columns] < 0).sum().sum())
    df[columns] = df[columns].clip(lower=0)
    if df["fdc_id"].duplicated().any():
        raise ValueError("duplicate fdc_id values")
    return df, negatives


def main(argv=None) -> int:
    import pandas as pd

    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--input", type=Path, default=RAW / "food_nutrition.csv")
    ap.add_argument("--output", type=Path, default=RAW / "food_nutrition_clean.csv")
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args(argv)

    df, negatives = clean(pd.read_csv(args.input))
    if args.check:
        existing = pd.read_csv(args.output)
        same = df.reset_index(drop=True).equals(existing.reset_index(drop=True))
        print(f"{negatives} negative values corrected; matches {args.output.name}: {same}")
        return 0 if same else 1
    df.to_csv(args.output, index=False)
    print(f"{negatives} negative values set to 0; wrote {len(df)} foods to {args.output}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
