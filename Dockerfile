FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    CHROMA_DB_PATH=/app/data/chroma_db \
    HF_HOME=/app/.cache/huggingface

WORKDIR /app

# Dependencies first so code changes don't invalidate this layer.
COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt

# Download the embedding model at build time: no network fetch or delay on
# the first request.
RUN python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('all-MiniLM-L6-v2')"

# Application code and the prebuilt Chroma database.
# Root-level .env and frontend files are intentionally excluded.
COPY backend/ ./backend/
COPY rag/ ./rag/
COPY graph/ ./graph/
COPY data/chroma_db/ ./data/chroma_db/
COPY data/derived/ ./data/derived/

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s \
    CMD python -c "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.getenv(\"PORT\", \"8000\")}/health', timeout=4)" || exit 1

CMD ["sh", "-c", "uvicorn backend.app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
