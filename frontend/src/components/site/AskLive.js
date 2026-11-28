"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { askRaw } from "@/services/api";
import { NUTRIENTS, detectFocusNutrient, formatFoodType, normalizeNutrientKey } from "@/lib/utils";
import { fmt, pop, useCountUp } from "./data";

const EXAMPLES = ["Which foods are high in calcium?", "Compare salmon and chicken.", "Which foods contain vitamin C?"];

const ORIGIN = {
  database: { text: "straight from the database", color: "var(--leaf)" },
  llm: { text: "explained, then number-checked", color: "var(--citrus)" },
  retrieved_facts: { text: "AI answer rejected, facts shown", color: "var(--saffron)" },
  none: { text: "nothing matched", color: "var(--cream-2)" },
};

const labelOf = (x) => (typeof x === "string" ? x : (x?.label ?? x?.name ?? x?.food ?? x?.key ?? ""));
const nutrientLabel = (k) => NUTRIENTS[normalizeNutrientKey(k)]?.label ?? String(k).replace(/_/g, " ");

function seeded(i, salt) {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function Lane({ kind, state, count, offline }) {
  const meaning = kind === "meaning";
  return (
    <div className={`nx-lane ${state}`} data-kind={kind}>
      <span className="nx-lane-tag">{meaning ? "by meaning" : "by links"}</span>
      <div className="nx-lane-track">
        {meaning ? (
          <svg viewBox="0 0 300 40" preserveAspectRatio="none" aria-hidden="true">
            {Array.from({ length: 22 }).map((_, i) => (
              <circle key={i} cx={8 + i * 13.3} cy={8 + seeded(i, 1) * 24} r={2 + seeded(i, 2) * 3} />
            ))}
          </svg>
        ) : (
          <svg viewBox="0 0 300 40" preserveAspectRatio="none" aria-hidden="true">
            <path d="M6 20 L70 8 L130 30 L190 10 L250 28 L294 14" fill="none" strokeWidth="2.5" />
            {[[6, 20], [70, 8], [130, 30], [190, 10], [250, 28], [294, 14]].map(([x, y]) => (
              <circle key={x} cx={x} cy={y} r="5" />
            ))}
          </svg>
        )}
        <i className="nx-lane-dot" />
      </div>
      <span className="nx-lane-count" aria-live="polite">
        {state === "done" ? (offline ? "offline" : `${count} ${meaning ? "records" : "rows"}`) : ""}
      </span>
    </div>
  );
}

function SourceCard({ source, focus, max, index }) {
  const n = source.nutrition ?? {};
  const meta = NUTRIENTS[focus];
  const val = focus && n[focus] != null ? Number(n[focus]) : null;
  const extra = ["calories", "protein", "fat", "carbohydrates", "fiber"].filter((k) => k !== focus && n[k] != null).slice(0, 3);
  return (
    <li className="nx-src" style={{ "--i": index }}>
      <h4 className="nx-src-name">{source.name}</h4>
      {val != null && meta ? (
        <div className="nx-src-big nx-display">
          {fmt(val, 2)}
          <small>{meta.unit}</small>
          <span className="nx-src-bar">
            <i style={{ width: `${max ? Math.max(4, (val / max) * 100) : 0}%` }} />
          </span>
          <span className="nx-src-cap">{meta.label}</span>
        </div>
      ) : null}
      <dl className="nx-src-vals">
        {extra.map((k) => (
          <div key={k}>
            <dt>{NUTRIENTS[k].label}</dt>
            <dd>
              {fmt(n[k], 1)} {NUTRIENTS[k].unit}
            </dd>
          </div>
        ))}
      </dl>
      <p className="nx-src-id">
        {source.food_type ? `${formatFoodType(source.food_type)} · ` : ""}
        {source.food_id != null ? `FDC ${source.food_id}` : "record"}
      </p>
    </li>
  );
}

export default function AskLive() {
  const [text, setText] = useState("");
  const [phase, setPhase] = useState("idle"); // idle | running | done | error
  const [asked, setAsked] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [showJson, setShowJson] = useState(false);
  const runId = useRef(0);

  async function run(question) {
    const q = question.trim();
    if (!q || phase === "running") return;
    const id = ++runId.current;
    setAsked(q);
    setText(q);
    setPhase("running");
    setResult(null);
    setError(null);
    setShowJson(false);
    pop(300, 0.15, "triangle");
    const minShow = new Promise((r) => setTimeout(r, 1600)); // let the animation play even when the answer is instant
    try {
      const [res] = await Promise.all([askRaw(q), minShow]);
      if (id !== runId.current) return;
      setResult(res);
      setPhase("done");
      pop(620, 0.18, "sine", 0.09);
    } catch (e) {
      await minShow;
      if (id !== runId.current) return;
      setError({ kind: e.kind ?? "http", message: e.message });
      setPhase("error");
    }
  }

  const data = result?.data;
  const entities = data?.graph_results?.entities ?? {};
  const intent = data?.graph_results?.intent;
  const stickers = useMemo(() => {
    if (!data) return [];
    const list = [];
    if (intent && intent !== "unknown") list.push({ k: "intent", text: intent.replace(/_/g, " "), c: "var(--citrus)" });
    (entities.nutrients ?? []).forEach((n) => list.push({ k: `n-${labelOf(n)}`, text: nutrientLabel(labelOf(n)), c: "var(--tomato)" }));
    (entities.foods ?? []).slice(0, 4).forEach((f) => list.push({ k: `f-${labelOf(f)}`, text: labelOf(f), c: "var(--saffron)" }));
    (entities.goals ?? []).forEach((g) => list.push({ k: `g-${labelOf(g)}`, text: labelOf(g), c: "#ff8fc0" }));
    (entities.categories ?? []).slice(0, 2).forEach((g) => list.push({ k: `c-${labelOf(g)}`, text: labelOf(g), c: "#c9a6f0" }));
    if (!list.length && detectFocusNutrient(asked)) {
      list.push({ k: "guess", text: nutrientLabel(detectFocusNutrient(asked)), c: "var(--tomato)" });
    }
    return list;
  }, [asked, data, intent, entities.nutrients, entities.foods, entities.goals, entities.categories]);

  const sources = (data?.sources ?? []).slice(0, 6);
  const focus =
    normalizeNutrientKey(labelOf((entities.nutrients ?? [])[0]) || "") ||
    detectFocusNutrient(asked);
  const focusKey = NUTRIENTS[focus] ? focus : detectFocusNutrient(asked);
  const max = Math.max(0, ...sources.map((s) => Number(s.nutrition?.[focusKey]) || 0));
  const vectorCount = (data?.sources ?? []).filter((s) => typeof s.score === "number").length;
  const graphRows = data?.graph_results?.results?.length ?? 0;
  const graphOffline = (data?.graph_results?.notes ?? []).some((n) => /unavailable/i.test(n));
  const seconds = useCountUp(Math.round((result?.ms ?? 0) / 10), phase === "done", 900);
  const laneState = phase === "running" ? "run" : phase === "done" ? "done" : "idle";
  const origin = ORIGIN[data?.answer_source] ?? ORIGIN.llm;

  return (
    <section id="ask" className="nx-scene nx-ask-scene" data-tone="cream" data-scene aria-label="Ask NutriX live">
      <i className="nx-blob" style={{ left: "92%", top: "8%", width: "36vmax", height: "36vmax", background: "radial-gradient(circle, #ffb21f 0%, rgba(255,178,31,0) 65%)", opacity: 0.6 }} />
      <h2 className="nx-h2">
        Ask it. <em>Watch it think.</em>
      </h2>

      <form
        className="nx-bigq"
        onSubmit={(e) => {
          e.preventDefault();
          run(text);
        }}
      >
        <label htmlFor="live-q" className="sr-only">
          Your nutrition question
        </label>
        <input id="live-q" value={text} onChange={(e) => setText(e.target.value)} maxLength={200} placeholder="Which foods have the most iron?" autoComplete="off" />
        <button type="submit" disabled={phase === "running" || !text.trim()} aria-label="Ask">
          {phase === "running" ? <span className="nx-spin" /> : "→"}
        </button>
      </form>
      <ul className="nx-chips">
        {EXAMPLES.map((ex) => (
          <li key={ex}>
            <button type="button" onClick={() => run(ex)} disabled={phase === "running"}>
              {ex}
            </button>
          </li>
        ))}
      </ul>

      <div className="nx-live" data-phase={phase} aria-live="polite">
        {phase === "idle" && (
          <p className="nx-live-idle nx-display" aria-hidden="true">
            this is the real thing<span>↑</span>
          </p>
        )}

        {phase !== "idle" && phase !== "error" && (
          <>
            <p className="nx-words" aria-label={asked}>
              {asked.split(/\s+/).map((w, i) => (
                <span
                  key={`${runId.current}-${i}`}
                  className="nx-word"
                  style={{
                    "--dx": `${(seeded(i, 3) - 0.5) * 160}px`,
                    "--dy": `${(seeded(i, 4) - 0.5) * 90 - 20}px`,
                    "--r": `${(seeded(i, 5) - 0.5) * 50}deg`,
                    "--d": `${i * 40}ms`,
                  }}
                >
                  {w}
                </span>
              ))}
            </p>
            <div className="nx-lanes">
              <Lane kind="meaning" state={laneState} count={vectorCount} />
              <Lane kind="links" state={laneState} count={graphRows} offline={graphOffline} />
            </div>
          </>
        )}

        {phase === "done" && data && (
          <div className="nx-result">
            <div className="nx-result-top">
              <div className="nx-time" title="Measured in your browser: request sent to answer received">
                <b className="nx-display">{(seconds / 100).toFixed(2)}</b>
                <span>s</span>
              </div>
              <span className="nx-origin" style={{ "--c": origin.color }}>
                {origin.text}
              </span>
              <ul className="nx-stickers">
                {stickers.map((s, i) => (
                  <li key={s.k} className="nx-sticker" style={{ "--rot": `${(seeded(i, 7) - 0.5) * 8}deg`, background: s.c, "--i": i }}>
                    {s.text}
                  </li>
                ))}
              </ul>
            </div>

            {sources.length > 0 ? (
              <ul className="nx-srcs">
                {sources.map((s, i) => (
                  <SourceCard key={`${s.food_id ?? s.name}-${i}`} source={s} focus={focusKey} max={max} index={i} />
                ))}
              </ul>
            ) : (
              <p className="nx-live-idle nx-display">No records matched. Try naming a food or a nutrient.</p>
            )}

            <div className="nx-result-actions">
              <Link className="nx-btn" href={`/chat?q=${encodeURIComponent(asked)}`}>
                Read the full answer →
              </Link>
              <button type="button" className="nx-btn ghost" aria-pressed={showJson} onClick={() => setShowJson((v) => !v)}>
                {"</>"} under the hood
              </button>
            </div>
            {showJson && (
              <pre className="nx-json" tabIndex={0}>
                {`POST /api/query\n${JSON.stringify(result.request)}\n\n→ ${Math.round(result.ms)} ms\n${JSON.stringify(result.data, null, 2)}`}
              </pre>
            )}
          </div>
        )}

        {phase === "error" && (
          <div className="nx-closed">
            <svg viewBox="0 0 160 120" width="160" aria-hidden="true">
              <rect x="16" y="40" width="128" height="70" rx="8" fill="#ff4a2b" stroke="#1a0805" strokeWidth="4" />
              <path d="M10 44L26 16H134L150 44Z" fill="#ffb21f" stroke="#1a0805" strokeWidth="4" strokeLinejoin="round" />
              <rect x="46" y="58" width="68" height="34" rx="6" fill="#f6ead6" stroke="#1a0805" strokeWidth="3" />
              <path d="M58 75H102" stroke="#1a0805" strokeWidth="4" strokeLinecap="round" />
              <path d="M80 40V30" stroke="#1a0805" strokeWidth="4" />
            </svg>
            <div>
              <p className="nx-display nx-closed-title">
                {error?.kind === "offline" ? "The kitchen is closed." : error?.kind === "timeout" ? "The kitchen is slow today." : "The kitchen hiccuped."}
              </p>
              {error?.kind === "offline" ? (
                <code>uvicorn backend.app.main:app --reload</code>
              ) : (
                <p className="nx-sub">{error?.message}</p>
              )}
              <button type="button" className="nx-btn" onClick={() => run(asked)}>
                Try again
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
