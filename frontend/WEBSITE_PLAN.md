# NutriX website: plan

Replace `/` with a warm, playful, interaction-first site. Restyle `/chat` to match.
Backend contract untouched. No new Python except possibly `graph/export_site_graph.py`.

## Look
- Palette: espresso `#1a0805`, cream `#f6ead6`, tomato `#ff4a2b`, saffron `#ffb21f`,
  beetroot `#d6246e`, citrus `#ffe14d`, plum `#5b2a86`, leaf `#3ccf6e` (sparingly).
  Scenes alternate dark / cream. Text pairs checked for WCAG AA (cream on espresso, espresso on cream/saffron/citrus).
- Type: Fraunces italic/roman (display) + Inter Tight (UI) via `next/font/google`.
- Grain overlay, blurred colour blobs, hand-drawn SVG food, stickers. No mono labels, no "01 —" headers, no corner brackets, no tables.

## Scenes (`/`)
1. **Plate (hero)**: 40 real foods as SVG stickers floating with own physics, repel cursor, drag onto plate;
   live gauges (per-100 g sums from `knowledge-graph.json`) with springs; flick off to clear; "Ask NutriX" input -> `/chat?q=`.
2. **Ask live**: real `POST /api/query`; question words burst apart, intent/entities stickers, two racing beams (meaning vs relationships),
   source foods drop in with real values + FDC ids, real latency, 3 examples, offline state, "look at itself" JSON toggle.
3. **Graph**: draggable/flingable elastic network (foods, nutrients, goals); click goal -> pulls nutrients -> richest foods (multi-hop). Values on hover.
4. **Map**: 13,694-point canvas, pan/zoom/pinch, hover names, clickable cluster labels fly-to, "drop your question" -> `/api/map/locate` pin + lines to neighbours.
5. **Catch the hallucination**: fake chatbot sentence (FAKE sticker), click suspicious numbers, stamp-check vs real record, rounds, score. Fake values = perturbed real ones.
6. **Outro**: big counters (13,694 / 310,953 / 384), team stickers, stack badges, giant "Open NutriX" button with a transition into `/chat`.

## Fourth wall (target >= 6)
cursor-following eyes on mascot; foods dodge cursor; tab title/favicon change on blur + welcome back; time-aware greeting;
idle peek (20 s); text-selection fact card (food names); scroll-velocity skew on stickers; custom cursor (fork / magnifier);
`?` shortcut sheet + arrow-key scene nav; Konami veg confetti; styled console.log; optional sound (muted by default).
Nothing collected; only the visitor's questions go to the NutriX API.

## Tech
- No new runtime packages: own small physics (verlet/spring) + canvas/SVG + CSS. Keeps first-load JS small.
  Heavy scenes (graph, map) via `next/dynamic` with `ssr:false`. IntersectionObserver pauses off-screen rAF loops.
- `prefers-reduced-motion`: static plate (click-to-add instead of drift), no physics drift, no autoplay motion.
- Mobile 390 px: touch drag, pinch zoom, stacked layouts.

## Files
```
src/app/layout.js            fonts, grain, global providers
src/app/globals.css          tokens + base (shared by / and /chat)
src/app/page.js              -> <Site/>
src/components/site/         Site.js, Plate.js, AskLive.js, GraphScene.js, MapScene.js, Grounding.js, Outro.js,
                             Food art (FoodArt.js), FourthWall.js, Cursor.js, data.js (loaders + helpers), site.css
src/components/chat/*        restyled (behaviour unchanged)
src/components/landing/*     deleted; landing.css deleted
```

## Order of work
1. tokens/fonts/layout + data helpers + FoodArt -> 2. Plate -> 3. AskLive -> 4. Graph -> 5. Map -> 6. Grounding -> 7. Outro + fourth wall
-> 8. chat restyle -> 9. verify (lint, build, Playwright shots desktop/phone/reduced-motion, pytest) -> 10. docs + commits.
Lint + build after each scene; screenshots reviewed against the brief.
