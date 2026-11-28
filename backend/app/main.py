# backend/app/main.py
import asyncio
import logging
import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(PROJECT_ROOT))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(PROJECT_ROOT / ".env")
# The embedding model is cached after the first download; these only hide noise.
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")

from fastapi import FastAPI, HTTPException  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402

from backend.schemas.query import (  # noqa: E402
    MapLocateRequest,
    MapLocateResponse,
    QueryRequest,
    QueryResponse,
    Source,
)
from backend.services.rag import answer_query  # noqa: E402
from rag.llm_client import LLMRequestTimeout, LLMServiceError  # noqa: E402

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)
# Library request logs (one line per model-file check) drown out the app's own.
for noisy in ("httpx", "huggingface_hub", "sentence_transformers"):
    logging.getLogger(noisy).setLevel(logging.WARNING)

# Must exceed graph (5 s) + LLM (15 s) + vector search, so the more specific
# LLM timeout error is reported first.
RAG_REQUEST_TIMEOUT_SECONDS = float(os.getenv("RAG_REQUEST_TIMEOUT_SECONDS", "25"))
WARM_UP_ON_STARTUP = os.getenv("WARM_UP_ON_STARTUP", "true").strip().lower() not in {"0", "false", "no"}

_status = {"vector_db": "not_loaded", "graph": "not_checked"}


def _warm_up() -> None:
    """Load the embedding model + Chroma collection and try Neo4j once, so the
    first user request does not pay the start-up cost."""
    from rag import retriever

    try:
        count = retriever.warm_up()
        _status["vector_db"] = f"ready ({count} documents)"
        logger.info("Vector database ready with %d documents", count)
    except Exception:
        _status["vector_db"] = "error"
        logger.exception("Vector database warm-up failed")

    try:
        from graph.graph_retriever import get_graph_retriever

        get_graph_retriever()
        _status["graph"] = "connected"
        logger.info("Knowledge graph connected")
    except Exception as exc:
        _status["graph"] = "unavailable"
        logger.warning("Knowledge graph unavailable at start-up (%s); vector-only answers until it is", type(exc).__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if WARM_UP_ON_STARTUP:
        await asyncio.to_thread(_warm_up)
    yield
    try:
        from graph.graph_retriever import close_graph

        close_graph()
    except Exception:
        logger.exception("Error closing the knowledge graph connection")


app = FastAPI(title="NutriX RAG Backend", lifespan=lifespan)

cors_origins_env = os.getenv("CORS_ORIGINS")
cors_origins = (
    [origin.strip().rstrip("/") for origin in cors_origins_env.split(",") if origin.strip()]
    if cors_origins_env is not None
    else ["http://localhost:3000", "http://127.0.0.1:3000"]
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


# --- Health check: confirm the server works ---
@app.get("/health")
def health_check():
    return {"status": "ok", "service": "nutrition-rag-backend", "components": dict(_status)}


# --- Embedding map: place a question among its nearest foods (website) ---
@app.post("/api/map/locate", response_model=MapLocateResponse)
async def map_locate(body: MapLocateRequest):
    from rag.embedding_map import MapUnavailable, locate

    try:
        return await asyncio.wait_for(asyncio.to_thread(locate, body.query), timeout=10)
    except MapUnavailable as exc:
        raise HTTPException(status_code=503, detail="The embedding map is not available on this server.") from exc
    except asyncio.TimeoutError as exc:
        raise HTTPException(status_code=504, detail="Placing the question took too long.") from exc
    except Exception as exc:
        logger.exception("Map locate failed")
        raise HTTPException(status_code=502, detail="Could not place the question on the map.") from exc


# --- Main query endpoint: the heart of the API ---
@app.post("/api/query", response_model=QueryResponse)
async def query(body: QueryRequest):
    logger.info("Query request started")
    try:
        rag = await asyncio.wait_for(
            answer_query(body.query, body.history),
            timeout=RAG_REQUEST_TIMEOUT_SECONDS,
        )
        sources = [Source(**s) for s in rag["sources"]]
    except LLMRequestTimeout as exc:
        logger.exception("LLM request timed out")
        raise HTTPException(status_code=504, detail="The LLM request timed out. Please try again.") from exc
    except LLMServiceError as exc:
        logger.exception("LLM service request failed")
        raise HTTPException(
            status_code=503,
            detail="The nutrition answer service is temporarily unavailable. Please try again shortly.",
        ) from exc
    except asyncio.TimeoutError as exc:
        logger.exception("RAG request exceeded its %s-second deadline", RAG_REQUEST_TIMEOUT_SECONDS)
        raise HTTPException(
            status_code=504,
            detail=f"RAG request timed out after {RAG_REQUEST_TIMEOUT_SECONDS:g} seconds.",
        ) from exc
    except Exception as exc:
        logger.exception("RAG pipeline failed")
        raise HTTPException(
            status_code=502,
            detail="The nutrition service could not complete your request. Please try again shortly.",
        ) from exc

    logger.info("Query request completed (answer_source=%s, sources=%d)", rag.get("answer_source"), len(sources))
    return QueryResponse(
        query=body.query,
        resolved_query=rag.get("resolved_query"),
        answer=rag["answer"],
        answer_source=rag.get("answer_source", "llm"),
        sources=sources,
        graph_results=rag.get("graph_results", {}),
        warnings=rag.get("warnings", []),
    )
