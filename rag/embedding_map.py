"""
Place a question on the website's embedding map.

t-SNE cannot project new points, so a question is placed at the
similarity-weighted centre of its nearest stored foods: the same neighbours
vector search retrieves for it. The map coordinates come from
rag/build_embedding_map.py.
"""
from __future__ import annotations

import json
import threading
from pathlib import Path

from .retriever import _get_collection, _get_model, extract_food_name

COORDS_PATH = Path(__file__).resolve().parents[1] / "data" / "derived" / "embedding_map_coords.json"
NEIGHBOURS = 12

_coords: dict[str, list[int]] | None = None
_lock = threading.Lock()


class MapUnavailable(RuntimeError):
    """The map coordinates file has not been built."""


def _get_coords() -> dict[str, list[int]]:
    global _coords
    if _coords is None:
        with _lock:
            if _coords is None:
                if not COORDS_PATH.exists():
                    raise MapUnavailable("Run `python -m rag.build_embedding_map` first.")
                _coords = json.loads(COORDS_PATH.read_text(encoding="utf-8"))
    return _coords


def locate(query: str, k: int = NEIGHBOURS) -> dict:
    coords = _get_coords()
    embedding = _get_model().encode(query).tolist()
    result = _get_collection().query(query_embeddings=[embedding], n_results=k, include=["documents", "distances"])

    neighbours = []
    for food_id, document, distance in zip(result["ids"][0], result["documents"][0], result["distances"][0]):
        if food_id not in coords:
            continue
        x, y = coords[food_id]
        similarity = max(0.0, 1 - distance / 2)  # unit vectors, squared L2
        neighbours.append({"fdc_id": int(food_id), "name": extract_food_name(document),
                           "x": x, "y": y, "similarity": round(similarity, 4)})
    if not neighbours:
        raise MapUnavailable("No neighbours found on the map.")

    # Sharpen the weights so the closest foods dominate the position.
    weights = [n["similarity"] ** 4 or 1e-9 for n in neighbours]
    total = sum(weights)
    return {
        "query": query,
        "x": round(sum(n["x"] * w for n, w in zip(neighbours, weights)) / total, 1),
        "y": round(sum(n["y"] * w for n, w in zip(neighbours, weights)) / total, 1),
        "neighbours": neighbours,
    }
