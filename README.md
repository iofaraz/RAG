# NutriX RAG

A knowledge-graph-enhanced nutrition question-answering system. Ask a question
in plain English ("Which foods are rich in calcium?", "Compare salmon and
chicken", "What foods support bone health?") and get an answer grounded in
USDA FoodData Central records, with the records shown alongside it.

Software Engineering semester project, in collaboration with Victreat Health
Tech (NSTP).

| Member | CMS |
|---|---|
| Muhammad Ali | 553575 |
| Muhammad Haroon Ahmed | 553116 |
| Sajeel Nadeem | 540994 |
| Faraz Rasheed | 572957 |

> NutriX provides general nutrition information from a dataset. It is not
> medical or dietary advice.

## How it works

```
Next.js UI ──POST /api/query──▶ FastAPI
                                   │ resolve follow-ups ("what about iron?")
                     ┌─────────────┴─────────────┐   (in parallel)
              ChromaDB vector search      Neo4j knowledge graph
              all-MiniLM-L6-v2            Food─CONTAINS→Nutrient─SUPPORTS→Goal
              13,694 food documents       Food─BELONGS_TO→FoodCategory
                     └─────────────┬─────────────┘
          rankings / amounts / comparisons → table built from graph rows
          everything else → Groq LLM (openai/gpt-oss-120b) on the combined context
                                   │
          grounding check: every number, range and table food must appear in
          the retrieved context, otherwise the retrieved values are listed instead
```

Each response says how its answer was produced (`answer_source`: `database`,
`llm`, `retrieved_facts` or `none`). If Neo4j is down the system keeps working
on vector search alone and shows a warning.

## Repository layout

| Path | Contents |
|---|---|
| `backend/` | FastAPI app (`app/main.py`), request/response schemas, service layer |
| `rag/` | Vector retrieval, follow-up resolution, LLM client, RAG pipeline, data build scripts |
| `graph/` | Neo4j schema, graph builder, category resolver, curated goals, graph retriever ([graph/README.md](graph/README.md)) |
| `frontend/` | Next.js chat interface ([frontend/README.md](frontend/README.md)) |
| `data/raw/` | USDA source tables and the cleaned `food_nutrition_clean.csv` (13,694 foods × 25 nutrients, per 100 g) |
| `data/rag_documents/` | One text document per food (generated) |
| `data/chroma_db/` | Prebuilt ChromaDB vector database (generated) |
| `tests/`, `graph/tests/` | Pytest suites |

## Setup

Requirements: Python 3.11+, Node.js 20+, a Neo4j 5 database (Desktop, Aura
Free or Docker), and a Groq API key.

```bash
# 1. Python dependencies (backend, graph builder, tests)
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt

# 2. Configuration
cp .env.example .env          # fill in NEO4J_PASSWORD and GROQ_API_KEY

# 3. Neo4j (example with Docker)
docker run --name neo4j-food -p 7474:7474 -p 7687:7687 -e NEO4J_AUTH=neo4j/choose-a-password neo4j:5

# 4. Build the knowledge graph (safe to re-run)
python -m graph.graph_builder

# 5. Start the API (http://127.0.0.1:8000, docs at /docs)
uvicorn backend.app.main:app --reload --reload-dir backend --reload-dir rag --reload-dir graph

# 6. Frontend (http://localhost:3000)
cd frontend && npm install && cp .env.example .env.local && npm run dev
```

On start-up the API loads the embedding model and vector database and tries
Neo4j once, so the first question is not slow. `GET /health` reports the
status of both.

### Website

`/` is the project website and `/chat` is the assistant (restyled to match).
The site is a sequence of playful scenes, each with something to do: build a
plate from 40 real foods, ask the live API and watch the answer arrive, grab
the knowledge graph, explore the map of 13,694 foods and drop a question on
it, and catch a fake chatbot's made-up numbers. Press `?` on the page for
shortcuts. Everything shown comes from the USDA data or the live API; the
only invented numbers are the ones in the game, and they are marked fake.
Only the home page's offline-capable scenes (plate, graph, map view, game)
work without the backend; the live demo, map pins and chat need it.

Its visualisations use real data exported to `frontend/public/data/`:

```bash
python -m graph.export_site_graph      # knowledge-graph slice (edit FOODS in the script to change foods)
python -m rag.build_embedding_map      # embedding map: PCA + t-SNE of the stored vectors (~1 min)
```

Run them again only if the dataset or vector database changes. Placing a
question on the map needs the backend (`POST /api/map/locate`).

Frontend layout: `frontend/src/components/site/` holds the scenes
(`Hero`, `AskLive`, `GraphScene`, `MapScene`, `Grounding`, `Outro`,
`FourthWall`, `FoodArt`) and one stylesheet per scene; `components/chat/`
holds the chat. The plan is in `frontend/WEBSITE_PLAN.md`.

### Rebuilding the data (optional)

The documents and vector database are already in the repository. To rebuild
them from the CSV:

```bash
python -m rag.clean_dataset --check     # food_nutrition.csv -> food_nutrition_clean.csv (negatives -> 0)
python -m rag.build_documents --check   # verify the documents match the CSV
python -m rag.build_documents           # regenerate data/rag_documents/
python -m rag.create_vector_db          # re-embed into data/chroma_db/ (upsert)
```

## API

`POST /api/query`

```json
{ "query": "What about iron?", "history": ["Which foods are rich in calcium?"] }
```

| Field | Type | Notes |
|---|---|---|
| `query` | string | 1–500 characters, required |
| `history` | string[] | earlier questions, oldest first; the last 5 are used, only for follow-ups |

Response:

```json
{
  "query": "What about iron?",
  "resolved_query": "Which foods are rich in iron?",
  "answer": "**Foods ranked by iron per 100 g** ...",
  "answer_source": "database",
  "sources": [{ "name": "...", "food_id": 168462, "food_type": "sr_legacy_food",
                "nutrition": { "iron": 2.71 }, "detail": "2.71 mg iron (per 100 g)",
                "score": null, "basis": "per 100 g", "source": "USDA FoodData Central" }],
  "graph_results": { "intent": "nutrient_foods", "confidence": "high", "...": "..." },
  "warnings": []
}
```

`POST /api/map/locate` with `{"query": "..."}` returns the question's position
on the website's embedding map and its 12 nearest foods.

Errors: `422` invalid input, `502` pipeline failure, `503` LLM unavailable or
rate-limited, `504` LLM or overall timeout. Error messages never include
upstream details.

`GET /health` → `{"status": "ok", "components": {"vector_db": "...", "graph": "..."}}`

## Configuration

All settings are environment variables (see `.env.example`):

| Variable | Default | Purpose |
|---|---|---|
| `GROQ_API_KEY` | — | required for LLM answers |
| `GROQ_MODEL` | `openai/gpt-oss-120b` | LLM model |
| `GROQ_REQUEST_TIMEOUT_SECONDS` | `15` | LLM deadline |
| `NEO4J_URI` / `NEO4J_USER` / `NEO4J_PASSWORD` / `NEO4J_DATABASE` | `bolt://localhost:7687` / `neo4j` / — / `neo4j` | knowledge graph |
| `CHROMA_DB_PATH` | `data/chroma_db` | vector database folder |
| `CORS_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | allowed frontend origins |
| `RAG_REQUEST_TIMEOUT_SECONDS` | `25` | overall per-request deadline |
| `GRAPH_RETRIEVAL_TIMEOUT_SECONDS` | `5` | graph lookup deadline |
| `WARM_UP_ON_STARTUP` | `true` | preload model and connections |
| `NEXT_PUBLIC_API_URL` (frontend) | `http://127.0.0.1:8000` | backend URL |

## Tests

```bash
pytest            # all suites; Neo4j integration tests skip without NEO4J_PASSWORD
```

* `tests/` — LLM client error handling, API error mapping, grounding check,
  answer and source building, follow-ups, vector retrieval parsing.
* `graph/tests/test_offline.py` — graph builder rows, category resolution,
  all query intents against a pandas stand-in (no Neo4j needed).
* `graph/tests/test_integration.py` — builds and queries a real Neo4j.

## Deployment

* **Backend:** `docker build -t nutrix-backend . && docker run -p 8000:8000 --env-file .env nutrix-backend`.
  The image includes the vector database and the embedding model.
* **Frontend:** Vercel, project root `frontend/`, with `NEXT_PUBLIC_API_URL`
  set to the backend URL. Add the Vercel URL to `CORS_ORIGINS`.
* **Graph:** Neo4j Aura (or any Neo4j 5); run `python -m graph.graph_builder`
  once against it.

## Known limitations

* Values are per 100 g; the dataset has no serving sizes.
* The graph's question understanding is rule-based (alias matching), so
  unusual phrasings fall back to vector search and the LLM.
* Nutrient–goal links (e.g. calcium → bone health) are a small, hand-curated
  set, clearly marked as such; they are not USDA data.
* 691 foods (mostly Foundation foods) have heuristic categories because
  `food.csv` / `food_category.csv` are not in `data/raw`.
