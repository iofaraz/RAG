"use client";

import { useEffect, useRef, useState } from "react";
import { NUTRIENTS } from "@/lib/utils";
import FoodArt from "./FoodArt";
import { fmt, pop, useGraph } from "./data";

const KEYS = ["calories", "protein", "fat", "carbohydrates", "fiber", "calcium", "iron", "potassium", "sodium", "vitamin_c", "magnesium", "zinc"];
const ROUNDS = 5;
const LEAD = ["is great: it has", "packs", "comes with", "gives you", "is rich in numbers:"];

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// A believable-but-wrong version of a real value: at least 35% off, shown with the same precision.
function perturb(value) {
  for (let tries = 0; tries < 20; tries++) {
    const factor = Math.random() < 0.5 ? rand(0.3, 0.62) : rand(1.6, 3.2);
    const decimals = value >= 100 ? 0 : value >= 10 ? 1 : 2;
    const fake = Number((value * factor).toFixed(decimals));
    if (Math.abs(fake - value) / value >= 0.35 && fmt(fake, 2) !== fmt(value, 2)) return fake;
  }
  return Number((value * 2.4).toFixed(1));
}

function buildRound(food) {
  const keys = shuffle(KEYS.filter((k) => (food.values[k] ?? 0) >= 1)).slice(0, 4);
  const roll = Math.random();
  const fakeCount = roll < 0.15 ? 0 : roll < 0.7 ? 1 : 2;
  const fakeIdx = new Set(shuffle([0, 1, 2, 3]).slice(0, fakeCount));
  return {
    food,
    lead: pick(LEAD),
    claims: keys.map((k, i) => {
      const real = food.values[k];
      const fake = fakeIdx.has(i);
      return { key: k, real, shown: fake ? perturb(real) : real, fake };
    }),
  };
}

export default function Grounding() {
  const graph = useGraph();
  const [rounds, setRounds] = useState(null);
  const [round, setRound] = useState(0);
  const [picks, setPicks] = useState(() => new Set());
  const [phase, setPhase] = useState("guess"); // guess | checking | checked | done
  const [stamped, setStamped] = useState(0);
  const [score, setScore] = useState(0);
  const timers = useRef([]);

  function newGame() {
    if (!graph) return;
    timers.current.forEach(clearTimeout);
    setRounds(shuffle(graph.foods.filter((f) => KEYS.filter((k) => (f.values[k] ?? 0) >= 1).length >= 4)).slice(0, ROUNDS).map(buildRound));
    setRound(0);
    setPicks(new Set());
    setPhase("guess");
    setStamped(0);
    setScore(0);
  }
  useEffect(() => {
    if (graph && !rounds) newGame();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const cur = rounds?.[round];

  function toggle(i) {
    if (phase !== "guess") return;
    pop(i % 2 ? 420 : 520, 0.06, "square", 0.03);
    setPicks((p) => {
      const n = new Set(p);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });
  }

  function check() {
    if (!cur || phase !== "guess") return;
    setPhase("checking");
    setStamped(0);
    cur.claims.forEach((c, i) => {
      timers.current.push(
        setTimeout(() => {
          setStamped(i + 1);
          pop(c.fake ? 200 : 640, 0.16, c.fake ? "sawtooth" : "triangle", 0.06);
        }, 500 + i * 650),
      );
    });
    timers.current.push(
      setTimeout(() => {
        const right = cur.claims.filter((c, i) => c.fake === picks.has(i)).length;
        setScore((s) => s + right);
        setPhase("checked");
      }, 500 + cur.claims.length * 650 + 300),
    );
  }

  function next() {
    if (round + 1 >= ROUNDS) {
      setPhase("done");
      return;
    }
    setRound((r) => r + 1);
    setPicks(new Set());
    setStamped(0);
    setPhase("guess");
  }

  const total = ROUNDS * 4;
  const verdict = score >= total - 1 ? "Eagle eyes." : score >= total * 0.75 ? "Sharp." : score >= total * 0.5 ? "Not bad." : "The chatbot fooled you.";

  return (
    <section id="game" className="nx-scene nx-game" data-tone="cream" data-scene aria-label="Catch the hallucination game">
      <i className="nx-blob" style={{ left: "8%", top: "90%", width: "40vmax", height: "40vmax", background: "radial-gradient(circle, #ffb21f 0%, rgba(255,178,31,0) 65%)", opacity: 0.5 }} />
      <div className="nx-game-grid">
        <div>
          <h2 className="nx-h2">
            Catch the <em>fib.</em>
          </h2>
          <p className="nx-sub">Tap the numbers you think are made up.</p>
          <ol className="nx-rounds" aria-label="Rounds">
            {Array.from({ length: ROUNDS }).map((_, i) => (
              <li key={i} data-state={i < round || phase === "done" ? "done" : i === round ? "now" : "todo"} />
            ))}
          </ol>
          <p className="nx-score nx-display" aria-live="polite">
            {score}
            <small>/{total}</small>
          </p>
        </div>

        <div className="nx-game-card">
          {!rounds && <p className="nx-live-idle nx-display">Loading real records…</p>}

          {cur && phase !== "done" && (
            <>
              <span className="nx-sticker nx-fake" style={{ "--rot": "-6deg" }}>
                Fake chatbot
              </span>
              <div className="nx-bubble">
                <FoodArt label={cur.food.label} size={74} className="nx-bubble-food" />
                <p>
                  <b>{cur.food.label}</b> {cur.lead}{" "}
                  {cur.claims.map((c, i) => {
                    const meta = NUTRIENTS[c.key];
                    const sus = picks.has(i);
                    const done = phase === "checked" || (phase === "checking" && stamped > i);
                    return (
                      <span key={c.key} className="nx-claim-wrap">
                        <button
                          type="button"
                          className="nx-claim"
                          data-sus={sus ? "1" : "0"}
                          data-result={done ? (c.fake ? "fake" : "real") : ""}
                          aria-pressed={sus}
                          disabled={phase !== "guess"}
                          onClick={() => toggle(i)}
                        >
                          {fmt(c.shown, 2)} {meta.unit}{c.key === "calories" ? "" : ` ${meta.label.startsWith("Vitamin") ? meta.label : meta.label.toLowerCase()}`}
                        </button>
                        {done && (
                          <span className="nx-stamp" data-kind={c.fake ? "fake" : "real"}>
                            {c.fake ? `✕ record: ${fmt(c.real, 2)} ${meta.unit}` : `✓ FDC ${cur.food.fdc_id}`}
                          </span>
                        )}
                        {i < cur.claims.length - 1 ? ", " : ""}
                      </span>
                    );
                  })}{" "}
                  per 100 g.
                </p>
              </div>

              <div className="nx-game-actions">
                {phase === "guess" && (
                  <button type="button" className="nx-btn" onClick={check}>
                    Check with NutriX {picks.size ? `(${picks.size})` : ""}
                  </button>
                )}
                {phase === "checking" && <span className="nx-live-idle nx-display" style={{ margin: 0 }}>Checking the records…</span>}
                {phase === "checked" && (
                  <>
                    <span className="nx-sticker" style={{ "--rot": "2deg", background: "var(--leaf)" }}>
                      {cur.claims.filter((c, i) => c.fake === picks.has(i)).length}/4 right
                    </span>
                    <button type="button" className="nx-btn" onClick={next}>
                      {round + 1 >= ROUNDS ? "See score →" : "Next food →"}
                    </button>
                  </>
                )}
              </div>
            </>
          )}

          {phase === "done" && (
            <div className="nx-final">
              <p className="nx-final-score nx-display">
                {score}
                <small>/{total}</small>
              </p>
              <p className="nx-final-verdict nx-display">{verdict}</p>
              <p className="nx-sub">NutriX runs this check on every answer, and drops any number it can&rsquo;t trace.</p>
              <button type="button" className="nx-btn" onClick={newGame}>
                Play again
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
