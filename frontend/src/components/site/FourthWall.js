"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import FoodArt from "./FoodArt";
import Mascot from "./Mascot";
import { fmt, pop, setSound, useGraph, useReducedMotion } from "./data";

const IDLE_MS = 20000;
const IDLE_QUESTIONS = ["Which fruit has the most vitamin C?", "Is tofu high in protein?", "Which foods are rich in iron?", "Compare salmon and tuna."];
const KONAMI = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"];
const VEG = ["🥦", "🥕", "🍅", "🥑", "🍋", "🌽", "🫐", "🍓", "🥬", "🍄"];

const SHEET = [
  ["← →", "previous / next scene"],
  ["Enter · Space", "put the focused food on the plate"],
  ["Drag a food", "fling it, or throw it off the plate"],
  ["Select a food name", "a real fact card"],
  ["M", "sound on / off"],
  ["?", "this sheet"],
  ["Esc", "close things"],
];

function faviconEmoji(emoji) {
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">${emoji}</text></svg>`)}`;
}

export function SoundToggle() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const h = () => setOn((v) => {
      setSound(!v);
      if (!v) pop(520, 0.12);
      return !v;
    });
    window.addEventListener("nx-toggle-sound", h);
    return () => window.removeEventListener("nx-toggle-sound", h);
  }, []);
  return (
    <button
      type="button"
      className="nx-pill"
      aria-pressed={on}
      aria-label={on ? "Sound on (press to mute)" : "Sound off (press to unmute)"}
      onClick={() => window.dispatchEvent(new Event("nx-toggle-sound"))}
    >
      {on ? "♪ on" : "♪ off"}
    </button>
  );
}

export default function FourthWall() {
  const graph = useGraph();
  const reduced = useReducedMotion();
  const [idle, setIdle] = useState(null); // {q}
  const [sheet, setSheet] = useState(false);
  const [fact, setFact] = useState(null);
  const [confetti, setConfetti] = useState(null);
  const closeRef = useRef(null);
  const graphRef = useRef(null);
  graphRef.current = graph;

  // console easter egg for curious developers
  useEffect(() => {
    if (window.__nxLogged) return;
    window.__nxLogged = true;
    console.log(
      "%c NutriX %c You opened the console. Respect.",
      "background:#ff4a2b;color:#1a0805;font:700 16px Georgia;padding:4px 10px;border-radius:6px",
      "font:600 13px system-ui;color:#ffb21f",
    );
    console.log(
      "How it works:\n 1. Your question is embedded (MiniLM, 384 dims) and searched in ChromaDB.\n 2. In parallel, a Neo4j graph answers exact Food→Nutrient questions.\n 3. Rankings and comparisons are built straight from the database.\n 4. Otherwise an LLM explains the retrieved records only, and any number not in them is rejected.\nEvery number has a source. Try the \"under the hood\" toggle on the live demo.",
    );
  }, []);

  // tab title + favicon react to the visitor leaving and returning
  useEffect(() => {
    const original = document.title;
    const link = document.querySelector('link[rel~="icon"]');
    const originalHref = link?.getAttribute("href");
    let timer;
    const onVis = () => {
      clearTimeout(timer);
      if (document.hidden) {
        document.title = "🥬 your plate is getting cold";
        link?.setAttribute("href", faviconEmoji("🥬"));
      } else {
        document.title = "👋 welcome back";
        link?.setAttribute("href", faviconEmoji("🍅"));
        timer = setTimeout(() => {
          document.title = original;
          if (originalHref) link?.setAttribute("href", originalHref);
        }, 2500);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      clearTimeout(timer);
      document.title = original;
      if (originalHref) link?.setAttribute("href", originalHref);
    };
  }, []);

  // idle: after ~20 s of nothing, a mascot peeks in with a question
  useEffect(() => {
    let timer;
    const arm = () => {
      clearTimeout(timer);
      setIdle(null);
      timer = setTimeout(() => setIdle({ q: IDLE_QUESTIONS[Math.floor(Math.random() * IDLE_QUESTIONS.length)] }), IDLE_MS);
    };
    arm();
    const events = ["pointermove", "keydown", "scroll", "touchstart", "pointerdown"];
    const onActivity = () => {
      if (!document.querySelector(".nx-peek[data-show='1']")) arm();
    };
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, onActivity));
    };
  }, []);

  // selecting a food name shows a real fact card
  useEffect(() => {
    let t;
    const check = () => {
      const g = graphRef.current;
      const sel = window.getSelection();
      const text = sel?.toString().trim().toLowerCase();
      if (!g || !text || text.length < 3 || text.length > 40 || !sel.rangeCount) {
        setFact(null);
        return;
      }
      const food = g.foods.find((f) => {
        const l = f.label.toLowerCase();
        return text === l || text === l.replace(/s$/, "") || text === `${l}s` || text.split(/\W+/).includes(l);
      });
      if (!food) {
        setFact(null);
        return;
      }
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      setFact({ food, x: rect.left + rect.width / 2, y: rect.bottom });
    };
    const onUp = () => {
      clearTimeout(t);
      t = setTimeout(check, 30);
    };
    const clear = () => setFact(null);
    document.addEventListener("mouseup", onUp);
    document.addEventListener("keyup", onUp);
    window.addEventListener("scroll", clear, { passive: true });
    return () => {
      document.removeEventListener("mouseup", onUp);
      document.removeEventListener("keyup", onUp);
      window.removeEventListener("scroll", clear);
      clearTimeout(t);
    };
  }, []);

  // keyboard: ? sheet, arrows between scenes, M for sound, Konami
  useEffect(() => {
    let seq = [];
    let last = 0;
    const onKey = (e) => {
      const el = document.activeElement;
      const typing = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
      if (e.key === "Escape") {
        setSheet(false);
        setFact(null);
        setIdle(null);
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      seq = [...seq, e.key.length === 1 ? e.key.toLowerCase() : e.key].slice(-KONAMI.length);
      if (seq.join() === KONAMI.join()) {
        setConfetti(Date.now());
        pop(700, 0.3, "triangle", 0.09);
        seq = [];
      }
      if (e.key === "?") {
        setSheet((v) => !v);
        return;
      }
      if (e.key.toLowerCase() === "m") {
        window.dispatchEvent(new Event("nx-toggle-sound"));
        return;
      }
      if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && !el?.closest?.(".nx-map-canvas, .nx-food, .nx-claim")) {
        const now = performance.now();
        if (now - last < 450) return;
        last = now;
        const scenes = [...document.querySelectorAll("[data-scene]")];
        const idx = scenes.findIndex((s) => s.getBoundingClientRect().bottom > window.innerHeight * 0.45);
        const to = scenes[Math.max(0, Math.min(scenes.length - 1, (idx < 0 ? scenes.length - 1 : idx) + (e.key === "ArrowRight" ? 1 : -1)))];
        to?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [reduced]);

  useEffect(() => {
    if (sheet) closeRef.current?.focus();
  }, [sheet]);
  useEffect(() => {
    if (!confetti) return undefined;
    const t = setTimeout(() => setConfetti(null), 5200);
    return () => clearTimeout(t);
  }, [confetti]);

  const factRows = fact
    ? ["calories", "protein", "fat", "carbohydrates", "fiber"].map((k) => [k, fact.food.values[k]]).filter(([, v]) => v != null)
    : [];
  const unit = { calories: "kcal", protein: "g", fat: "g", carbohydrates: "g", fiber: "g" };
  const label = { calories: "Calories", protein: "Protein", fat: "Fat", carbohydrates: "Carbs", fiber: "Fibre" };

  return (
    <>
      <div className="nx-peek" data-show={idle ? "1" : "0"} role="status" aria-live="polite">
        {idle && (
          <>
            <Mascot size={78} mood="oh" />
            <div className="nx-peek-bubble">
              <p className="nx-display">Still there?</p>
              <Link href={`/chat?q=${encodeURIComponent(idle.q)}`}>{idle.q} →</Link>
              <button type="button" onClick={() => setIdle(null)} aria-label="Dismiss">
                ×
              </button>
            </div>
          </>
        )}
      </div>

      {fact && (
        <div className="nx-fact" style={{ left: Math.max(8, Math.min(fact.x - 120, window.innerWidth - 248)), top: fact.y + 10 }} role="status">
          <FoodArt label={fact.food.label} size={54} />
          <div>
            <b className="nx-display">{fact.food.name}</b>
            <dl>
              {factRows.map(([k, v]) => (
                <div key={k}>
                  <dt>{label[k]}</dt>
                  <dd>
                    {fmt(v, 1)} {unit[k]}
                  </dd>
                </div>
              ))}
            </dl>
            <small>USDA FDC {fact.food.fdc_id} · per 100 g</small>
          </div>
        </div>
      )}

      {sheet && (
        <div className="nx-sheet-back" onClick={() => setSheet(false)}>
          <div className="nx-sheet" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onClick={(e) => e.stopPropagation()}>
            <h2 className="nx-display">Shortcuts</h2>
            <dl>
              {SHEET.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <p className="nx-sheet-egg">There is a secret code. It&rsquo;s a classic.</p>
            <button ref={closeRef} type="button" className="nx-btn" onClick={() => setSheet(false)}>
              Close
            </button>
          </div>
        </div>
      )}

      {confetti && !reduced && (
        <div className="nx-confetti" aria-hidden="true">
          {Array.from({ length: 56 }).map((_, i) => (
            <span
              key={i}
              style={{
                left: `${(i * 37) % 100}%`,
                animationDelay: `${(i % 14) * 0.12}s`,
                animationDuration: `${2.6 + ((i * 7) % 10) / 5}s`,
                fontSize: `${26 + ((i * 13) % 30)}px`,
              }}
            >
              {VEG[i % VEG.length]}
            </span>
          ))}
        </div>
      )}
      <button type="button" className="nx-help" onClick={() => setSheet(true)} aria-label="Keyboard shortcuts">
        ?
      </button>
    </>
  );
}
