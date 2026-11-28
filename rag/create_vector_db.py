"""
Build (or update) the ChromaDB vector database from data/rag_documents/*.txt.

    python -m rag.build_documents     # regenerate the documents from the CSV (optional)
    python -m rag.create_vector_db    # embed and store them

Run from the project root. Uses upsert keyed by FDC id, so re-running updates
existing entries instead of failing or duplicating them.
"""
from __future__ import annotations

import os
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DOCUMENTS_DIR = PROJECT_ROOT / "data" / "rag_documents"
DB_DIR = Path(os.getenv("CHROMA_DB_PATH", str(PROJECT_ROOT / "data" / "chroma_db"))).expanduser()
if not DB_DIR.is_absolute():
    DB_DIR = PROJECT_ROOT / DB_DIR

EMBEDDING_MODEL = "all-MiniLM-L6-v2"
COLLECTION_NAME = "food_nutrition"
BATCH_SIZE = 500


def main() -> None:
    import chromadb
    from sentence_transformers import SentenceTransformer

    files = sorted(DOCUMENTS_DIR.glob("*.txt"))
    if not files:
        raise SystemExit(f"No documents in {DOCUMENTS_DIR}. Run `python -m rag.build_documents` first.")
    print(f"Documents found: {len(files):,}")

    print("Loading embedding model...")
    model = SentenceTransformer(EMBEDDING_MODEL)

    client = chromadb.PersistentClient(path=str(DB_DIR))
    collection = client.get_or_create_collection(name=COLLECTION_NAME)

    for start in range(0, len(files), BATCH_SIZE):
        batch = files[start:start + BATCH_SIZE]
        print(f"Embedding documents {start + 1:,} to {start + len(batch):,}...")
        documents = [path.read_text(encoding="utf-8") for path in batch]
        embeddings = model.encode(documents, show_progress_bar=False).tolist()
        collection.upsert(ids=[path.stem for path in batch], documents=documents, embeddings=embeddings)

    print("\n" + "=" * 70)
    print("VECTOR DATABASE READY")
    print("=" * 70)
    print(f"Documents stored: {collection.count():,}")
    print(f"Database location: {DB_DIR}")


if __name__ == "__main__":
    main()
