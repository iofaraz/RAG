"""
Semantic (vector) retrieval over the ChromaDB collection of food documents.

Each stored document is one USDA food in the format written by
rag/build_documents.py. Results are returned with the food's real FDC id,
data type and every nutrient value parsed from the document, keyed by the
same nutrient keys the knowledge graph uses (graph/schema.py).
"""
from __future__ import annotations

import logging
import os
import re
import threading
from pathlib import Path

from graph import schema
from graph.graph_retriever import NUTRIENT_ALIASES, _extract_aliases, _norm

from .build_documents import SECTIONS

log = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parents[1]

DB_DIR = Path(
    os.getenv("CHROMA_DB_PATH", str(PROJECT_ROOT / "data" / "chroma_db"))
).expanduser()
if not DB_DIR.is_absolute():
    DB_DIR = PROJECT_ROOT / DB_DIR

EMBEDDING_MODEL = "all-MiniLM-L6-v2"
COLLECTION_NAME = "food_nutrition"

# Document label ("Saturated fat") -> nutrient key ("saturated_fat"), and back.
LABEL_TO_KEY = {
    label.casefold(): schema.NUTRIENT_BY_COLUMN[column].key
    for _, fields in SECTIONS
    for label, column, _ in fields
}
KEY_TO_LABEL = {
    schema.NUTRIENT_BY_COLUMN[column].key: label
    for _, fields in SECTIONS
    for label, column, _ in fields
}

_LINE = re.compile(r"^\s*([A-Za-z][A-Za-z0-9 ]*?)\s*:\s*([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s*(\S+)\s*$", re.MULTILINE)

_model = None
_collection = None
_lock = threading.Lock()


def _get_model():
    global _model
    if _model is None:
        with _lock:
            if _model is None:
                from sentence_transformers import SentenceTransformer

                log.info("Loading embedding model %s", EMBEDDING_MODEL)
                _model = SentenceTransformer(EMBEDDING_MODEL)
    return _model


def _get_collection():
    global _collection
    if _collection is None:
        with _lock:
            if _collection is None:
                import chromadb

                client = chromadb.PersistentClient(path=str(DB_DIR))
                _collection = client.get_collection(name=COLLECTION_NAME)
    return _collection


def warm_up() -> int:
    """Load the embedding model and open the collection. Returns the document count."""
    _get_model().encode("warm up")
    return _get_collection().count()


def is_ready() -> bool:
    return _model is not None and _collection is not None


# ------------------------------------------------------------------ parsing
def detect_nutrients(query: str) -> list[str]:
    """Nutrient keys mentioned in the query, longest alias first
    ("saturated fat" -> saturated_fat, not fat; "iron" only as a whole word)."""
    _, found = _extract_aliases(_norm(query or ""), NUTRIENT_ALIASES)
    return found


def detect_nutrient(query: str) -> str | None:
    found = detect_nutrients(query)
    return found[0] if found else None


def wants_low(query: str, nutrient_key: str) -> bool:
    """True for 'low in sodium' / 'low sodium' style questions about this nutrient."""
    text = _norm(query or "")
    aliases = [alias for alias, key in NUTRIENT_ALIASES.items() if key == nutrient_key]
    return any(re.search(rf"\b(?:low|lowest|less|least)\s+(?:in\s+)?{re.escape(a)}", text) for a in aliases)


def parse_document(document: str) -> dict:
    """Food name, id, type and {nutrient_key: (value, unit)} from one document."""
    def field(name):
        match = re.search(rf"^{name}:\s*(.+?)\s*$", document, re.MULTILINE)
        return match.group(1) if match else None

    nutrients = {}
    for label, value, unit in _LINE.findall(document):
        key = LABEL_TO_KEY.get(label.casefold())
        if key and key not in nutrients:
            nutrients[key] = (float(value), unit)
    food_id = field("Food ID")
    return {
        "food": field("Food") or "Unknown",
        "food_id": int(food_id) if food_id and food_id.isdigit() else food_id,
        "food_type": field("Food Type"),
        "source": field("Source") or schema.USDA_SOURCE,
        "nutrients": nutrients,
    }


def extract_value(document, label):
    """Value of one labelled line ("Protein") in a document, or None."""
    key = LABEL_TO_KEY.get(str(label).casefold())
    parsed = parse_document(document)["nutrients"]
    return parsed[key][0] if key in parsed else None


def extract_food_name(document):
    return parse_document(document)["food"]


# ------------------------------------------------------------------ retrieval
def retrieve_foods(query, n_candidates=30, top_k=5):
    """Semantic search, then (if the question names a nutrient) keep foods that
    report it and rank them by that nutrient's amount per 100 g."""
    query_embedding = _get_model().encode(query).tolist()
    results = _get_collection().query(query_embeddings=[query_embedding], n_results=n_candidates)

    documents = results.get("documents", [[]])[0]
    distances = (results.get("distances") or [[None] * len(documents)])[0]

    nutrient = detect_nutrient(query)
    foods = []
    for document, distance in zip(documents, distances):
        parsed = parse_document(document)
        value, unit = parsed["nutrients"].get(nutrient, (None, None)) if nutrient else (None, None)
        foods.append({
            "food": parsed["food"],
            "food_id": parsed["food_id"],
            "food_type": parsed["food_type"],
            "source": parsed["source"],
            "nutrient": nutrient,
            "nutrient_label": KEY_TO_LABEL.get(nutrient) if nutrient else None,
            "value": value,
            "unit": unit,
            "nutrition": {key: v for key, (v, _) in parsed["nutrients"].items()},
            # all-MiniLM-L6-v2 embeddings are unit-length and Chroma's default
            # space is squared L2, so cosine similarity = 1 - d / 2.
            "score": round(1 - distance / 2, 4) if distance is not None else None,
            "document": document,
        })

    if nutrient:
        foods = [food for food in foods if food["value"] is not None]
        foods.sort(key=lambda food: food["value"], reverse=not wants_low(query, nutrient))

    return foods[:top_k]
