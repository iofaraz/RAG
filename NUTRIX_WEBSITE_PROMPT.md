# Brief: rebuild the NutriX website as an unforgettable interactive experience

You are working in the NutriX RAG repository (Next.js 16 frontend in `frontend/`,
FastAPI backend in `backend/`, RAG code in `rag/`, Neo4j graph code in `graph/`).
Your job: **replace the current home page (`/`) with a vibrant, highly interactive,
presentation-first website**, and restyle the chat page (`/chat`) to match.
This is a university Software Engineering project; the goal is that the
examiner opens it and says "wow" within five seconds, then plays with it for five minutes.

Read this whole brief before writing code. Then plan, build in stages, and verify
each stage visually (see "How to work").

---

## 1. The verdict on the current site (do not repeat these mistakes)

The current landing page (`frontend/src/components/landing/*`, `frontend/src/app/landing.css`)
was judged to be **"AI slop"**. Specifically:

- Near-black background with a single neon lime/teal accent and monospace labels:
  the most recognisable AI-generated look. **Do not use a dark-green/black palette.**
- "01 — SECTION LABEL" headers, corner brackets on every panel, identical cards in a grid,
  data tables, long paragraphs. Template-looking and text-heavy.
- Too much reading. **Nobody reads.** The site must *show*, not *explain*.
- Not interactive enough: mostly things that animate *at* you, not things you *do*.

You may reuse the *data and logic* from those files (the force-graph physics, the
embedding-map renderer, scroll-progress hooks), but **throw away the visual design**
and rewrite the components. Delete what you don't use.

## 2. Hard rules

1. **Very little text.** Max ~12 words per headline, max one short sentence of body
   copy per scene, and most scenes should have *no* paragraph at all. If something
   needs explaining, make it an interaction, an animation or a label on a picture.
   No section of the page should look like a document. No tables on the landing page.
2. **Vibrant, warm, confident colour.** Reference site: **https://busybox.io**. Its
   mood: deep warm brown/oxblood base (#1a0805-ish), hot red/orange accents, glowing
   orbit diagrams, rich contrast. Go further than it: food is colourful. Proposed
   direction (refine it, but keep the spirit, and make sure text contrast passes WCAG AA):
   - base: warm espresso `#1a0805` and a cream/paper `#f6ead6` used for whole scenes (alternate dark and light scenes)
   - tomato red `#ff4a2b`, saffron `#ffb21f`, beetroot `#d6246e`, citrus `#ffe14d`, plum `#5b2a86`,
     with fresh leaf green `#3ccf6e` used sparingly (never as the main accent)
   - big expressive type: pair a characterful display serif (e.g. *Instrument Serif*,
     *Fraunces* or *Playfair Display* italic) with a clean grotesk (e.g. *Inter Tight*,
     *Satoshi*-like via Google Fonts). Huge sizes, tight leading, mixed italic/roman.
   - texture: grain/noise overlay, soft blurred colour blobs, real-feeling shadows.
   - shapes: food illustrations drawn in SVG (fruit, leaves, a plate, a bowl), blob shapes,
     stickers, hand-drawn underlines and arrows. Playful but premium, like a design studio
     site, not a SaaS template.
3. **Interactivity first.** Every scene must have something the visitor can *do*: drag,
   hover, type, click, scrub, throw, toggle. Passive animation alone is not enough.
4. **Break the fourth wall.** The site should know the visitor is there and talk to them
   (ideas in §5). Playful, never creepy, never collecting anything.
5. **Everything shown is real.** Any nutrient value, food name, count or claim must come
   from the real data files or the live API (see §3). Never invent nutrition numbers.
   If something is a deliberately fake example (e.g. a "hallucinating chatbot" line),
   it must be visibly marked as fake in the UI itself (e.g. a "fake" sticker).
6. **Performance and accessibility still matter.** 60 fps on a mid-range laptop;
   pause off-screen animation; respect `prefers-reduced-motion` (provide a calm version);
   keyboard accessible; works on a phone (390 px wide). No layout shift on load.
7. **Keep the backend contract.** Do not change the API. Do not break `/chat` functionality.

## 3. Real assets you must build on

Read these files first; they are the raw material:

| What | Where | Notes |
|---|---|---|
| Knowledge-graph slice | `frontend/public/data/knowledge-graph.json` | 40 everyday foods (with all nutrient values per 100 g, FDC id), 18 nutrients, 6 health goals, 131 links (`CONTAINS` with amount/unit/percentile, `SUPPORTS` with basis). Regenerate with `python -m graph.export_site_graph`; edit `FOODS` in `graph/export_site_graph.py` to change which foods are included. |
| Embedding map | `frontend/public/data/embedding-map.json` | All 13,694 foods: `ids`, `x`, `y` (0–1000, real MiniLM vectors → PCA → t-SNE), `g` (group index), `groups`, `names`. Real clusters: meats, fruit, drinks, grains… |
| Chat API | `POST {NEXT_PUBLIC_API_URL}/api/query` | body `{query, history[]}` → `{answer (markdown), answer_source: database\|llm\|retrieved_facts\|none, resolved_query, sources[{name, food_id, food_type, nutrition{key: value}, detail, score}], graph_results{intent, confidence, entities, results, notes}, warnings[]}` |
| Map API | `POST /api/map/locate` | body `{query}` → `{x, y, neighbours[{fdc_id, name, x, y, similarity}]}`: places any text on the embedding map |
| Health | `GET /health` | `{components: {vector_db, graph}}` |
| Client helpers | `frontend/src/services/api.js` | `askQuestion`, `locateOnMap`, `API_BASE_URL` |
| Nutrient labels/units | `frontend/src/lib/utils.js` | `NUTRIENTS` (25 keys), `normalizeNutrientKey`, `formatFoodType` |
| Facts you may display | — | 13,694 USDA foods · 25 nutrients · 310,953 Food→Nutrient relationships · 409 categories · 384-dimension vectors · values are per 100 g · data: USDA FoodData Central · LLM: Groq `openai/gpt-oss-120b` · team: Muhammad Ali (553575), Muhammad Haroon Ahmed (553116), Sajeel Nadeem (540994), Faraz Rasheed (572957) · partner: Victreat Health Tech (NSTP) |

What NutriX does, in one breath (for you, not for the page): it answers nutrition
questions from USDA data by searching two ways at once (semantic vector search in
ChromaDB + exact relationships in a Neo4j knowledge graph), builds tables straight from
the database for rankings/comparisons, lets an LLM explain other questions using only
the retrieved records, and **rejects any AI answer containing a number that isn't in
the records**. That last part, "every number has a source", is the soul of the product.

## 4. The experience (scenes)

Think of the page as a sequence of **scenes**, each a full-viewport moment, with very
little text. Below is a strong starting direction; improve on it freely, but every
scene must keep the "real data + interaction" rule.

**Scene 1: The plate (hero).** A big illustrated plate in the centre on a warm background.
Around it, the 40 real foods float as colourful illustrated "stickers" or blobs, drifting
with physics and repelled by the cursor. **Drag foods onto the plate**: live, animated
nutrient gauges (calories, protein, fibre, iron, calcium, vitamin C… real per-100 g values
from `knowledge-graph.json`, summed per 100 g portion) fill up with satisfying spring motion.
A one-line headline (e.g. *"What's really on your plate?"*) and one input:
"Ask NutriX anything" → goes to `/chat?q=…` (the chat page already auto-asks `?q=`).
A "Clear plate" flick gesture (throw foods off the plate). This scene alone should make people play.

**Scene 2: Ask it live, on the page.** A huge input. When the visitor types a question,
it **actually calls `/api/query`** and turns the real response into a cinematic sequence:
the words of the question break apart, the parsed nutrient/intent from `graph_results`
appear as stickers, two animated "search beams" (meaning vs relationships) race, and the
real top foods from `sources` drop in as cards/chips with their real values and FDC ids.
Show the real latency (measure it client-side). Offer 3 one-click example questions.
If the backend is offline, show a playful offline state ("the kitchen is closed, start the backend").

**Scene 3: The knowledge graph you can touch.** Food → nutrient → goal as a physical,
draggable network (nodes are colourful blobs; grab and fling them; links stretch like
elastic). Clicking a goal (e.g. *Bone health*) pulls in its nutrients and then the foods
richest in them: the multi-hop idea shown, not told. Values on hover only.

**Scene 4: The map of 13,694 foods.** The embedding map, full-bleed, restyled in the
new palette, **pan + zoom with mouse/trackpad/pinch**, hover to see names, and a
"drop your question" input that calls `/api/map/locate` and animates a pin falling
onto the map with lines to its real neighbours. Maybe let the visitor "fly" to
clusters by clicking big floating cluster labels. One line of text at most.

**Scene 5: Catch the hallucination (game).** A fake chatbot sentence about a food, with
3–4 numbers (clearly stickered **FAKE CHATBOT**). The visitor clicks the numbers they
think are made up; then NutriX "checks" each one against the real record (from
`knowledge-graph.json` values) with a stamp animation: ✓ matches FDC 168462 / ✕ no
source. Score at the end. Make several rounds from real foods (generate the fake numbers
by perturbing real ones; always mark them fake). This teaches grounding without a paragraph.

**Scene 6: Outro.** Giant animated numbers (13,694 · 310,953 · 384), team names as
playful stickers, the stack as logos/badges, and a huge "Open NutriX →" button that
morphs into the chat as you click (shared-element or page transition).

You may reorder, merge or replace scenes if you find something better, but keep: a hero
you can play with, a live demo against the real API, a touchable graph, the embedding map,
and a grounding moment.

## 5. Fourth-wall ideas (use several, tastefully)

- The page notices the cursor: eyes on an illustrated character/food follow it; foods
  dodge it; the headline reacts to hover.
- Tab title and favicon change when the visitor leaves (e.g. *"🥬 your plate is getting cold"*)
  and welcome them back.
- Time-aware greeting: *"Late-night snack research?"* after 11 pm, *"Breakfast?"* in the morning.
- Idle detection: after ~20 s of no movement, a food sticker peeks in and asks a question.
- Text selection: selecting a food name pops a tiny live fact card from the real data.
- Scroll velocity makes stickers wobble/skew; scrolling back up rewinds a scene.
- Custom cursor that becomes a fork over draggable foods and a magnifier over the map.
- Keyboard: press `?` for a shortcut sheet; arrow keys move through scenes; a hidden
  Konami-code easter egg (e.g. confetti of vegetables).
- DevTools: a styled `console.log` message for curious developers/examiners
  ("You opened the console. Respect. Here's how the pipeline works…").
- The site can "look at itself": a toggle that reveals the live API request/response
  JSON behind Scene 2 (shows it's real, and engineers love it).
- Optional sound (muted by default, clear toggle): soft pops when dropping foods.

Nothing may be collected or sent anywhere except the visitor's own questions to the NutriX API.

## 6. Chat page (`/chat`)

Keep all behaviour of `frontend/src/components/chat/*` (history/follow-ups, answer
labels, sources, warnings, `?q=` auto-ask, 500-char limit). **Restyle it** in the same
brand: warm palette, display type for the question, answers as beautiful cards, source
foods as colourful chips/cards with their key values as mini gauges, the answer origin
(`database` / `llm` / `retrieved_facts` / `none`) shown as a playful badge, smooth
enter animations, a back-to-home link. Markdown tables in answers must still render
(restyle them to fit). More chat redesign references may come later; keep it consistent and clean.

## 7. Technology

- Next.js 16 App Router. **Read `frontend/AGENTS.md`:** this Next.js version has changes;
  check `frontend/node_modules/next/dist/docs/` before using any Next API you are unsure of.
- You may add well-maintained packages if they earn their place, e.g. `gsap` (+ScrollTrigger),
  `lenis` (smooth scroll), `motion` (Framer Motion), `matter-js` (2D physics for the plate
  and stickers), `ogl` or `three`/`@react-three/fiber` (WebGL backgrounds/blobs). Keep the
  first-load JS reasonable; lazy-load heavy scenes (`next/dynamic`, `ssr: false` for canvas/WebGL).
- Fonts via `next/font/google`. Illustrations as inline SVG components (draw them; no stock images, no copyrighted characters or logos except the tech-stack badges as simple text badges).
- Tailwind v4 is available (`@import "tailwindcss"` in `globals.css`); you may use it or CSS modules. Keep styles organised.
- Do not touch Python code except, if needed, `graph/export_site_graph.py` to export more
  foods/fields for the site (then re-run it). Do not modify the backend API.

## 8. How to work

1. Explore: read `README.md`, `CHANGELOG.md`, `frontend/AGENTS.md`, the files in §3,
   `frontend/src/app/*`, `frontend/src/components/**`.
2. Write a short plan (scenes, packages, file structure) in `frontend/WEBSITE_PLAN.md`.
3. Build scene by scene. After each scene:
   - `cd frontend && npm run lint && npm run build` must pass;
   - run `npm run dev` and **look at it**: if Playwright is available
     (`npx playwright screenshot` or a small script), capture desktop (1440×900) and
     phone (390×844) screenshots at several scroll positions and review them critically
     against this brief (colour, text amount, interactivity, polish). Fix what's weak.
4. The backend runs separately (`uvicorn backend.app.main:app --reload --reload-dir backend --reload-dir rag --reload-dir graph`,
   needs `.env`); use it to test Scene 2, Scene 4 and the chat. Everything else must
   work without the backend.
5. Before finishing: test reduced motion, keyboard navigation, mobile, and that no scene
   shows invented numbers. Run `python -m pytest` from the repo root (must still pass).
6. Commit on the current branch in small, well-described commits. Update `CHANGELOG.md`
   (new version entry) and the "Website" section of `README.md`. Do not commit `.env`,
   `node_modules`, or build output.

## 9. Definition of done

- Opening `/` feels like a crafted studio website: vibrant, warm, playful, premium. No
  dark-green/neon look, no section-label template, no tables, almost no paragraphs.
- Within 5 seconds a visitor is dragging food onto a plate.
- Scene 2 answers a real question through the real API with a memorable animation.
- The graph and the map can be touched, dragged and zoomed.
- The grounding game works from real records with fake numbers clearly marked.
- At least four fourth-wall moments are live.
- `/chat` matches the new brand and still works fully.
- Lint, build and Python tests pass; mobile and reduced-motion versions are good.
