# Changelog

## 1.1.2 (2026-11-28)
- Comparisons choose a representative record per food: values recorded for
  the compared nutrients, the plain food rather than a dish or variant, raw /
  plain forms first ("salmon" -> "Fish, salmon, raw", not a wing with skin or
  a salmon salad). No more "Not available" for calories in simple comparisons.
- Amounts in comparisons are rounded for display (18.4062 g -> 18.41 g).
- Nutrient rankings place dry / uncooked / not-reconstituted products after
  everyday foods (dry milk powder, uncooked grits, dried seaweed).
- "What category does X belong to?" is answered from the graph as a table with
  the category source, without the LLM; name-prefix guesses are dropped when
  a USDA category exists.

## 1.1.1 (2026-11-28)
- "Best foods for iron deficiency" and similar questions are answered as a
  nutrient ranking: condition words (deficiency, boost, intake, ...) are no
  longer read as food names, and a food-list question whose leftover words
  match no food falls back to ranking by the nutrient.
- LLM prompt forbids explaining how nutrients act in the body unless the
  context says so.
- Backend logs no longer list every model-file check; README's run command
  reloads only on backend code changes (not on `frontend/node_modules`).

## 1.1 — clean-up release (2026-11-28)

### Data and knowledge graph
- **Categories now come from USDA.** The WWEIA step never ran: it looked for a
  `code`/`id` column, but the USDA file names it `wweia_food_category`. Every
  food fell back to the name-prefix guess (2,440 "categories"). Fixed, and SR
  Legacy foods now get their USDA food group from the NDB number. Result:
  13,003 of 13,694 foods (95%) carry a USDA category; 409 categories in total.
- Everyday words ("fish", "dairy", "beef", …) map to USDA groups in category questions.
- Nutrient rankings list everyday foods first; powders, isolates, tablets, baby
  foods, formulated bars etc. come after them unless asked for. "Which foods
  are rich in calcium?" no longer starts with rennin tablets.
- "low", "lowest", "including", "supplements" and similar words are no longer
  read as food names ("foods low in sodium and high in protein" works).
- Removed a quadratic list filter in rankings (up to 13k × 13k comparisons).
- Shared graph connection is thread-safe; after a failed connection, retries
  wait 30 s instead of costing every request a 5 s timeout. Neo4j connection
  timeout is configurable (default 5 s).
- `format_for_llm` tolerates partial rows and is now what the LLM receives
  (previously raw Python dicts).

### RAG pipeline and API
- Vector and graph retrieval run in parallel.
- Vector nutrient detection reuses the graph's alias matcher: "saturated fat"
  is not "fat", "iron" only as a whole word, "low in X" sorts ascending.
- Vector results carry the real FDC ID, data type, all nutrients and a
  similarity score; they are shown as sources when the graph has no rows
  (previously dropped whenever the graph recognised an intent).
- Follow-up questions ("What about iron?", "And chicken?") are resolved
  against the conversation (`history` in the request, `resolved_query` in the response).
- Every response states `answer_source` (`database`, `llm`, `retrieved_facts`,
  `none`); a warning is added when an LLM answer is replaced.
- Start-up warm-up loads the embedding model and vector store and tries Neo4j;
  `/health` reports both. Overall timeout raised to 25 s so the LLM's own 15 s
  timeout is reported first.
- Blank questions are rejected; logging replaces `print`; CORS restricted to
  GET/POST without credentials; model, timeouts and temperature (0.2) configurable.

### Frontend
- All 25 nutrients have labels and units; backend nutrient keys are normalised
  (vitamin C, B12, folate etc. now appear on cards).
- No more invented IDs ("ID Salmon-0"): only real FDC IDs are shown, with
  readable food types and a similarity score.
- Answer card says how the answer was produced; "Interpreted as …" for follow-ups.
- 500-character limit with counter; 35 s request timeout; clearer 422/504 messages.
- Auto-scroll to the newest answer.
- Header SVG uses React attribute names and unique gradient ids.
- Removed unused `mockData.js`; README rewritten; `.env.example` added.

### Reproducibility, tooling, docs
- `rag/clean_dataset.py` reproduces `food_nutrition_clean.csv` (10 negative
  carbohydrate values set to 0); `rag/build_documents.py` reproduces all
  13,694 documents byte for byte; `create_vector_db` uses upsert.
- `pytest.ini`, `requirements-dev.txt`; `neo4j` moved into backend requirements.
- Dockerfile caches dependencies, pre-downloads the embedding model and adds a
  health check; `.dockerignore` added.
- Removed committed `pytest_tmp/` and `.vscode/`.
- Root README written; graph README updated (Groq, not Gemini; category sources).
- New tests: `tests/test_fixes.py` and category/ranking tests in `graph/tests/test_offline.py`.
