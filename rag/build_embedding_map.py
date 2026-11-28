"""
Build the 2D "embedding map" shown on the website from the real vectors in
the ChromaDB collection (no re-embedding needed).

    python -m rag.build_embedding_map

Reads every stored all-MiniLM-L6-v2 vector (HNSW segment + SQLite write
queue), reduces 384 -> 50 dimensions with PCA, then 50 -> 2 with t-SNE, and
writes:

  frontend/public/data/embedding-map.json   points for the browser
  data/derived/embedding_map_coords.json    {fdc_id: [x, y]} for the backend,
                                            which places a question on the map
                                            among its nearest foods.

t-SNE takes a few minutes on a laptop. Rebuild only when the vector database
changes.
"""
from __future__ import annotations

import glob
import json
import pickle
import sqlite3
from pathlib import Path

import numpy as np

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DB_DIR = PROJECT_ROOT / "data" / "chroma_db"
CSV = PROJECT_ROOT / "data" / "raw" / "food_nutrition_clean.csv"
WEB_OUT = PROJECT_ROOT / "frontend" / "public" / "data" / "embedding-map.json"
API_OUT = PROJECT_ROOT / "data" / "derived" / "embedding_map_coords.json"
DIM = 384
GRID = 1000  # coordinates are integers 0..GRID

# Broad colour groups for the map, matched against the USDA category name.
GROUPS = [
    ("Fruit", ("fruit", "juice", "berr", "apple", "citrus", "banana", "melon")),
    ("Vegetables", ("vegetable", "potato", "tomato", "lettuce", "spinach", "broccoli", "carrot", "onion")),
    ("Grains & baked", ("cereal", "grain", "pasta", "bread", "baked", "rice", "tortilla", "cracker", "bagel", "rolls", "cake", "cookie", "pie", "pastr", "crackers", "pancake")),
    ("Dairy & eggs", ("dairy", "milk", "cheese", "yogurt", "egg", "cream")),
    ("Meat & poultry", ("beef", "pork", "lamb", "veal", "game", "poultry", "chicken", "turkey", "sausage", "luncheon", "meat", "bacon", "ham", "frankfurter", "liver")),
    ("Fish & seafood", ("fish", "shellfish", "seafood", "tuna", "salmon", "shrimp")),
    ("Legumes, nuts & seeds", ("legume", "bean", "nut", "seed", "peanut", "soy", "tofu")),
    ("Sweets & snacks", ("sweet", "snack", "candy", "candies", "dessert", "chocolate", "chips", "pretzel", "popcorn", "sugar", "ice cream")),
    ("Drinks", ("beverage", "coffee", "tea", "soda", "soft drink", "alcohol", "beer", "wine", "liquor", "water", "smoothie", "shake")),
    ("Mixed dishes & fast food", ("fast food", "restaurant", "meal", "entree", "mixed dish", "pizza", "sandwich", "burger", "burrito", "taco", "soup", "sauce", "gravy", "salad")),
    ("Fats, oils & spices", ("fat", "oil", "butter", "margarine", "dressing", "spice", "herb", "condiment")),
    ("Baby foods", ("baby", "infant", "toddler")),
]
OTHER = "Other"


def load_vectors() -> tuple[list[str], np.ndarray]:
    seg = Path(glob.glob(str(DB_DIR / "*/"))[0])
    meta = pickle.load(open(seg / "index_metadata.pickle", "rb"))
    count = meta["total_elements_added"]
    raw = np.fromfile(seg / "data_level0.bin", dtype=np.uint8)
    per = len(raw) // count
    rec = raw.reshape(count, per)
    # hnswlib level-0 record: links (4 + 4*M0 bytes) | vector (4*DIM) | label (8)
    vec_start = per - 8 - 4 * DIM
    vectors = rec[:, vec_start:vec_start + 4 * DIM].copy().view(np.float32)
    labels = rec[:, per - 8:].copy().view(np.uint64).ravel()
    by_id = {meta["label_to_id"][int(label)]: v for label, v in zip(labels, vectors)}

    # Vectors not yet flushed to the HNSW segment live in the SQLite queue.
    con = sqlite3.connect(f"file:{DB_DIR / 'chroma.sqlite3'}?mode=ro", uri=True)
    for food_id, blob in con.execute("SELECT id, vector FROM embeddings_queue WHERE vector IS NOT NULL ORDER BY seq_id"):
        by_id[food_id] = np.frombuffer(blob, dtype=np.float32)
    ids = sorted(by_id, key=int)
    return ids, np.stack([by_id[i] for i in ids])


def group_for(text: str) -> str:
    text = text.lower()
    for name, words in GROUPS:
        if any(w in text for w in words):
            return name
    return OTHER


def main() -> None:
    import pandas as pd
    from sklearn.decomposition import PCA
    from sklearn.manifold import TSNE

    from graph.category_resolver import resolve_categories
    from graph.schema import RAW_DIR

    ids, vectors = load_vectors()
    print(f"Loaded {len(ids):,} vectors of dimension {vectors.shape[1]}")

    reduced = PCA(n_components=50, random_state=0).fit_transform(vectors)
    print("PCA done; running t-SNE (a few minutes) ...")
    xy = TSNE(n_components=2, perplexity=40, init="pca", metric="cosine",
              random_state=0, max_iter=1000).fit_transform(reduced)

    lo, hi = xy.min(axis=0), xy.max(axis=0)
    grid = np.rint((xy - lo) / (hi - lo) * GRID).astype(int)

    df = pd.read_csv(CSV).set_index("fdc_id")
    categories = resolve_categories(df.reset_index(), RAW_DIR)
    group_names = [name for name, _ in GROUPS] + [OTHER]
    names, groups = [], []
    for food_id in ids:
        fid = int(food_id)
        name = str(df.loc[fid, "food_name"]) if fid in df.index else food_id
        category = categories.get(fid, ("", ""))[0]
        names.append(name)
        groups.append(group_names.index(group_for(f"{category} {name}")))

    WEB_OUT.parent.mkdir(parents=True, exist_ok=True)
    WEB_OUT.write_text(json.dumps({
        "source": "all-MiniLM-L6-v2 vectors from the NutriX ChromaDB collection; PCA(50) + t-SNE(2)",
        "grid": GRID,
        "groups": group_names,
        "ids": [int(i) for i in ids],
        "x": grid[:, 0].tolist(),
        "y": grid[:, 1].tolist(),
        "g": groups,
        "names": names,
    }, separators=(",", ":")), encoding="utf-8")

    API_OUT.parent.mkdir(parents=True, exist_ok=True)
    API_OUT.write_text(json.dumps({i: [int(a), int(b)] for i, (a, b) in zip(ids, grid)}, separators=(",", ":")),
                       encoding="utf-8")
    print(f"Wrote {WEB_OUT} ({WEB_OUT.stat().st_size / 1e6:.1f} MB) and {API_OUT}")


if __name__ == "__main__":
    main()
