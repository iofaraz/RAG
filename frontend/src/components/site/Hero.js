"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import FoodArt from "./FoodArt";
import Mascot from "./Mascot";
import { clamp, fmt, pop, useGraph, useInView, useReducedMotion } from "./data";

// bar = share of the FDA Daily Value; the number shown is the real per-100 g sum from the USDA records.
const GAUGES = [
  { key: "calories", label: "Calories", unit: "kcal", dv: 2000, color: "#ff4a2b" },
  { key: "protein", label: "Protein", unit: "g", dv: 50, color: "#ff5aa5" },
  { key: "fiber", label: "Fibre", unit: "g", dv: 28, color: "#3ccf6e" },
  { key: "iron", label: "Iron", unit: "mg", dv: 18, color: "#b98cff" },
  { key: "calcium", label: "Calcium", unit: "mg", dv: 1300, color: "#ffe14d" },
  { key: "vitamin_c", label: "Vitamin C", unit: "mg", dv: 90, color: "#ffb21f" },
];
const PLATE_MAX = 12;

function layoutFor(W, H) {
  const mobile = W < 760;
  const topR = mobile ? 66 : 84;
  const botR = mobile ? 282 : 214;
  const headR = mobile ? 118 : 0;
  const availH = H - topR - botR - headR;
  const pr = clamp(Math.min(mobile ? W * 0.34 : W * 0.23, availH * 0.46), 84, 250);
  const cx = mobile ? W / 2 : W * 0.64;
  const cy = topR + headR + (H - topR - headR - botR) / 2;
  return { W, H, mobile, topR, botR, headR, pr, cx, cy, r: mobile ? 22 : 38 };
}

function greeting(date) {
  const h = date.getHours();
  if (h >= 23 || h < 5) return "Late-night snack research?";
  if (h < 11) return "Breakfast?";
  if (h < 15) return "Lunch o'clock.";
  if (h < 18) return "Snack time?";
  return "Dinner thoughts?";
}

function slot(k, lay) {
  const ang = k * 2.399963 + 0.6;
  const rad = lay.pr * (0.1 + 0.5 * Math.sqrt(k / PLATE_MAX));
  return { x: lay.cx + Math.cos(ang) * rad, y: lay.cy + Math.sin(ang) * rad * 0.92 };
}

export default function Hero() {
  const graph = useGraph();
  const reduced = useReducedMotion();
  const router = useRouter();
  const [stageRef, inView] = useInView("100px");
  const stageEl = useRef(null);
  const [lay, setLay] = useState(null);
  const [plate, setPlate] = useState([]);
  const [hello, setHello] = useState("Hungry for facts?");
  const [question, setQuestion] = useState("");
  const [dropped, setDropped] = useState(false);

  const bodies = useRef([]);
  const plateRef = useRef([]);
  const layRef = useRef(null);
  const inViewRef = useRef(false);
  const reducedRef = useRef(false);
  const ptr = useRef({ x: -999, y: -999, in: false });
  const drag = useRef(null);
  const plateEl = useRef(null);
  const gaugeEls = useRef([]);
  const gaugeState = useRef(GAUGES.map(() => ({ val: 0, vel: 0, text: "" })));
  const targets = useRef(GAUGES.map(() => 0));
  const sv = useRef({ last: 0, v: 0 });

  inViewRef.current = inView;
  reducedRef.current = reduced;

  useEffect(() => {
    setHello(greeting(new Date()));
  }, []);

  // measure the stage
  useEffect(() => {
    const el = stageEl.current;
    if (!el) return undefined;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const next = layoutFor(rect.width, rect.height);
      layRef.current = next;
      setLay(next);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const commitPlate = useCallback((next) => {
    plateRef.current = next;
    setPlate(next);
    const g = graphRef.current;
    if (!g) return;
    GAUGES.forEach((gauge, gi) => {
      targets.current[gi] = next.reduce((sum, idx) => sum + (g.foods[idx].values[gauge.key] ?? 0), 0);
    });
  }, []);
  const graphRef = useRef(null);
  graphRef.current = graph;

  // create bodies once the real data is loaded
  useEffect(() => {
    if (!graph || !lay || bodies.current.length) return;
    bodies.current = graph.foods.map((food, i) => {
      const a = Math.random() * Math.PI * 2;
      return {
        i,
        label: food.label,
        x: lay.r + Math.random() * (lay.W - lay.r * 2),
        y: lay.topR + Math.random() * (lay.H - lay.topR - lay.botR),
        vx: Math.cos(a) * 0.6,
        vy: Math.sin(a) * 0.6,
        rot: (Math.random() - 0.5) * 30,
        s: 1,
        ts: 1,
        mode: "free",
        ph: Math.random() * 100,
        el: null,
      };
    });
    // settle: push overlapping foods apart before the first paint
    for (let n = 0; n < 80; n++) separate(bodies.current, lay);
    bodies.current.forEach((b) => {
      const d = Math.hypot(b.x - lay.cx, b.y - lay.cy);
      if (d < lay.pr + lay.r) {
        b.x = lay.cx + ((b.x - lay.cx) / (d || 1)) * (lay.pr + lay.r * 1.5);
        b.y = lay.cy + ((b.y - lay.cy) / (d || 1)) * (lay.pr + lay.r * 1.5);
      }
    });
  }, [graph, lay]);

  // the physics loop
  useEffect(() => {
    if (!graph) return undefined;
    let frame;
    let last = performance.now();
    const loop = (now) => {
      frame = requestAnimationFrame(loop);
      const L = layRef.current;
      if (!L || !inViewRef.current) {
        last = now;
        return;
      }
      const dt = clamp((now - last) / 16.667, 0.2, 2.2);
      last = now;
      const still = reducedRef.current;

      // scroll velocity -> stickers lag and skew
      const y = window.scrollY;
      sv.current.v += ((y - sv.current.last) - sv.current.v) * 0.2;
      sv.current.last = y;
      const skew = clamp(sv.current.v * 0.35, -14, 14);

      const list = bodies.current;
      const onPlate = plateRef.current;
      for (const b of list) {
        if (!b.el) continue;
        if (b.mode === "drag") {
          const d = drag.current;
          if (d) {
            const tx = ptr.current.x + d.ox;
            const ty = ptr.current.y + d.oy;
            const px = b.x;
            const py = b.y;
            b.x += (tx - b.x) * 0.55;
            b.y += (ty - b.y) * 0.55;
            b.vx = (b.x - px) / dt;
            b.vy = (b.y - py) / dt;
          }
          b.ts = 1.18;
        } else if (b.mode === "plate") {
          const k = onPlate.indexOf(b.i);
          if (k >= 0) {
            const s = slot(k, L);
            b.vx = (b.vx + (s.x - b.x) * 0.1 * dt) * Math.pow(0.7, dt);
            b.vy = (b.vy + (s.y - b.y) * 0.1 * dt) * Math.pow(0.7, dt);
            b.x += b.vx * dt;
            b.y += b.vy * dt;
          }
          b.ts = L.mobile ? 0.78 : 0.86;
        } else {
          b.ts = 1;
          if (still) {
            b.vx = 0;
            b.vy = 0;
          }
          if (!still) {
            const t = now * 0.001;
            b.vx += Math.sin(t * 0.6 + b.ph) * 0.012 * dt;
            b.vy += Math.cos(t * 0.5 + b.ph * 1.7) * 0.012 * dt;
            const sp = Math.hypot(b.vx, b.vy);
            if (sp < 0.18) {
              b.vx += Math.cos(b.ph) * 0.02;
              b.vy += Math.sin(b.ph) * 0.02;
            }
            if (ptr.current.in) {
              const dx = b.x - ptr.current.x;
              const dy = b.y - ptr.current.y;
              const d = Math.hypot(dx, dy);
              const reach = L.r * 3.4;
              if (d < reach && d > 0.01 && !drag.current) {
                // strongest at mid range, fading to nothing under the cursor so a food can still be grabbed
                const near = clamp((d - L.r * 0.9) / (L.r * 1.2), 0, 1);
                const f = (1 - d / reach) * 0.8 * near * dt;
                b.vx += (dx / d) * f;
                b.vy += (dy / d) * f;
              }
            }
            b.vy -= sv.current.v * 0.01;
          }
          // keep the headline readable on wide screens
          if (!L.mobile) {
            const zx = L.W * 0.25;
            const zy = L.cy - 10;
            const hx = b.x - zx;
            const hy = b.y - zy;
            if (Math.abs(hx) < L.W * 0.23 && Math.abs(hy) < 170) {
              b.vx += (hx > 0 ? 1 : -1) * 0.035 * dt;
              b.vy += (hy > 0 ? 1 : -1) * 0.05 * dt;
            }
          }
          // keep the plate clear
          const dx = b.x - L.cx;
          const dy = b.y - L.cy;
          const d = Math.hypot(dx, dy) || 1;
          const min = L.pr + L.r * 0.7;
          if (d < min) {
            const push = (min - d) * 0.06 * dt;
            b.vx += (dx / d) * push;
            b.vy += (dy / d) * push;
          }
          const cap = 14;
          const sp = Math.hypot(b.vx, b.vy);
          if (sp > cap) {
            b.vx = (b.vx / sp) * cap;
            b.vy = (b.vy / sp) * cap;
          }
          const damp = Math.pow(sp > 3 ? 0.985 : 0.992, dt);
          b.vx *= damp;
          b.vy *= damp;
          b.x += b.vx * dt;
          b.y += b.vy * dt;
        }
        // walls (the bottom band belongs to gauges + input)
        if (b.mode !== "drag") {
          const top = (L.mobile ? L.topR + L.headR - 4 : L.topR - 10) + L.r;
          const bottom = L.H - L.botR - 4;
          if (b.x < L.r) { b.x = L.r; b.vx = Math.abs(b.vx) * 0.8; }
          if (b.x > L.W - L.r) { b.x = L.W - L.r; b.vx = -Math.abs(b.vx) * 0.8; }
          if (b.y < top) { b.y = top; b.vy = Math.abs(b.vy) * 0.8; }
          if (b.y > bottom && b.mode === "free") { b.y = bottom; b.vy = -Math.abs(b.vy) * 0.8; }
        }
        b.s += (b.ts - b.s) * 0.18 * dt;
      }
      separate(list, L, still ? 1.5 : dt);

      for (const b of list) {
        if (!b.el) continue;
        const tilt = b.mode === "drag" ? clamp(b.vx * 1.4, -22, 22) : b.mode === "plate" ? b.rot * 0.5 : b.rot + clamp(b.vx * 2, -20, 20);
        b.el.style.transform = `translate3d(${(b.x - L.r * 1.15).toFixed(1)}px, ${(b.y - L.r * 1.15).toFixed(1)}px, 0) rotate(${tilt.toFixed(1)}deg) skewX(${skew.toFixed(1)}deg) scale(${b.s.toFixed(3)})`;
      }

      // springy gauges
      GAUGES.forEach((gauge, gi) => {
        const g = gaugeState.current[gi];
        if (still) {
          g.val = targets.current[gi];
        } else {
          g.vel = (g.vel + (targets.current[gi] - g.val) * 0.09 * dt) * Math.pow(0.84, dt);
          g.val += g.vel * dt;
        }
        const shown = Math.max(0, g.val);
        const text = fmt(shown, shown < 10 ? 1 : 0);
        const els = gaugeEls.current[gi];
        if (els) {
          if (g.text !== text) {
            els.num.textContent = text;
            g.text = text;
          }
          els.bar.style.transform = `scaleX(${clamp(shown / gauge.dv, 0, 1).toFixed(3)})`;
          els.root.dataset.full = shown >= gauge.dv ? "1" : "0";
        }
      });

      const hot = drag.current && Math.hypot(ptr.current.x - L.cx, ptr.current.y - L.cy) < L.pr;
      if (plateEl.current) plateEl.current.dataset.hot = hot ? "1" : "0";
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [graph]);

  // ---- pointer handling (one set of listeners; foods are found by data-food) ----
  const localPoint = (e) => {
    const rect = stageEl.current.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  function toPlate(idx) {
    const cur = plateRef.current.filter((i) => i !== idx);
    const b = bodies.current[idx];
    if (cur.length >= PLATE_MAX) {
      const out = bodies.current[cur.shift()];
      fling(out, layRef.current);
    }
    b.mode = "plate";
    commitPlate([...cur, idx]);
    pop(380 + Math.random() * 160, 0.11, "triangle");
    setDropped(true);
    const el = plateEl.current;
    if (el) {
      el.classList.remove("nx-bump");
      void el.offsetWidth;
      el.classList.add("nx-bump");
    }
  }

  function fling(b, L, strength = 1) {
    b.mode = "free";
    const dx = b.x - L.cx;
    const dy = b.y - L.cy;
    const d = Math.hypot(dx, dy) || 1;
    b.vx = (dx / d) * (9 + Math.random() * 5) * strength;
    b.vy = (dy / d) * (9 + Math.random() * 5) * strength;
  }

  function onPointerDown(e) {
    const btn = e.target.closest("[data-food]");
    if (!btn || e.button > 0) return;
    const idx = Number(btn.dataset.food);
    const b = bodies.current[idx];
    const p = localPoint(e);
    ptr.current = { x: p.x, y: p.y, in: true };
    const wasOnPlate = b.mode === "plate";
    drag.current = { idx, id: e.pointerId, ox: b.x - p.x, oy: b.y - p.y, startX: p.x, startY: p.y, moved: 0, wasOnPlate, hist: [{ t: performance.now(), x: p.x, y: p.y }] };
    btn.setPointerCapture?.(e.pointerId);
    btn.style.zIndex = 50;
    b.mode = "drag";
    if (wasOnPlate) commitPlate(plateRef.current.filter((i) => i !== idx));
  }

  function onPointerMove(e) {
    const p = localPoint(e);
    ptr.current.x = p.x;
    ptr.current.y = p.y;
    ptr.current.in = e.pointerType !== "touch";
    const d = drag.current;
    if (!d) return;
    d.moved = Math.max(d.moved, Math.hypot(p.x - d.startX, p.y - d.startY));
    const now = performance.now();
    d.hist.push({ t: now, x: p.x, y: p.y });
    while (d.hist.length > 2 && now - d.hist[0].t > 90) d.hist.shift();
  }

  function endDrag(e) {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    const L = layRef.current;
    const b = bodies.current[d.idx];
    if (b.el) b.el.style.zIndex = "";
    // release velocity from the last 90 ms only; a pause before letting go means a gentle drop
    const nowT = performance.now();
    const h = d.hist.filter((s) => nowT - s.t <= 90);
    let vx = 0;
    let vy = 0;
    if (h.length >= 2) {
      const span = Math.max(16, h[h.length - 1].t - h[0].t);
      vx = ((h[h.length - 1].x - h[0].x) / span) * 16.667;
      vy = ((h[h.length - 1].y - h[0].y) / span) * 16.667;
    }
    const sp = Math.hypot(vx, vy);
    if (sp > 26) {
      vx = (vx / sp) * 26;
      vy = (vy / sp) * 26;
    }
    if (e.type === "pointercancel") {
      b.mode = "free";
      return;
    }
    if (d.moved < 7) {
      // a tap toggles
      if (d.wasOnPlate) {
        fling(b, L, 0.8);
      } else {
        toPlate(d.idx);
      }
      return;
    }
    const inside = Math.hypot(b.x - L.cx, b.y - L.cy) < L.pr * 0.95;
    if (inside && sp < 22) {
      toPlate(d.idx);
    } else {
      // thrown (or dropped outside): flick it away
      b.mode = "free";
      b.vx = vx;
      b.vy = vy;
    }
  }

  function clearPlate() {
    const L = layRef.current;
    plateRef.current.forEach((i) => fling(bodies.current[i], L, 1.4));
    commitPlate([]);
    pop(240, 0.2, "sawtooth", 0.04);
  }

  function onKeyFood(e, idx) {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    const b = bodies.current[idx];
    if (b.mode === "plate") {
      commitPlate(plateRef.current.filter((i) => i !== idx));
      fling(b, layRef.current, 0.6);
    } else {
      toPlate(idx);
    }
  }

  function submit(e) {
    e.preventDefault();
    const q = question.trim();
    router.push(q ? `/chat?q=${encodeURIComponent(q)}` : "/chat");
  }

  const summary = plate.length
    ? `Plate has ${plate.length} food${plate.length === 1 ? "" : "s"}: ${GAUGES.map((g, gi) => `${fmt(targets.current[gi])} ${g.unit} ${g.label}`).join(", ")} per 100 g portions.`
    : "The plate is empty.";

  const foods = graph?.foods ?? [];
  const mood = plate.length === 0 ? "smile" : plate.length > 7 ? "oh" : "yum";

  return (
    <section id="plate" className="nx-hero" aria-label="Build a plate" data-scene>
      <div className="nx-hero-bg" aria-hidden="true">
        <i className="nx-blob" style={{ left: "52%", top: "30%", width: "62vmax", height: "62vmax", background: "radial-gradient(circle, #ff4a2b 0%, rgba(255,74,43,0) 62%)", opacity: 0.55 }} />
        <i className="nx-blob" style={{ left: "6%", top: "62%", width: "44vmax", height: "44vmax", background: "radial-gradient(circle, #d6246e 0%, rgba(214,36,110,0) 62%)", opacity: 0.45 }} />
        <i className="nx-blob" style={{ left: "88%", top: "78%", width: "40vmax", height: "40vmax", background: "radial-gradient(circle, #ffb21f 0%, rgba(255,178,31,0) 62%)", opacity: 0.35 }} />
      </div>

      <div
        ref={(el) => {
          stageEl.current = el;
          stageRef.current = el;
        }}
        className="nx-stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={() => {
          ptr.current.in = false;
        }}
      >
        <div className="nx-hl-wrap">
          <p className="nx-kicker">{hello}</p>
          <h1 className="nx-hl nx-display">
            <span>What&rsquo;s</span> <span>really</span> <span>on</span> <span>your</span> <em>plate?</em>
          </h1>
        </div>

        {lay && (
          <>
            <svg
              className="nx-cutlery"
              style={{ left: lay.cx - lay.pr - (lay.mobile ? 26 : 46), top: lay.cy - lay.pr * 0.55, height: lay.pr * 1.1 }}
              viewBox="0 0 30 110"
              aria-hidden="true"
            >
              <path d="M5 4V32C5 40 10 42 12 42V106H18V42C20 42 25 40 25 32V4M12 4V30M18 4V30" stroke="#f6ead6" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <svg
              className="nx-cutlery"
              style={{ left: lay.cx + lay.pr + (lay.mobile ? 6 : 18), top: lay.cy - lay.pr * 0.55, height: lay.pr * 1.1 }}
              viewBox="0 0 30 110"
              aria-hidden="true"
            >
              <path d="M10 4C22 12 22 40 14 52V106H10Z" fill="#f6ead6" />
            </svg>

            <div
              ref={plateEl}
              className="nx-plate"
              data-hot="0"
              style={{ left: lay.cx - lay.pr, top: lay.cy - lay.pr, width: lay.pr * 2, height: lay.pr * 2 }}
              aria-hidden="true"
            >
              <svg viewBox="0 0 200 200" width="100%" height="100%">
                <defs>
                  <radialGradient id="plate-in" cx="40%" cy="35%" r="80%">
                    <stop offset="0" stopColor="#fffaf0" />
                    <stop offset="1" stopColor="#f0dcbc" />
                  </radialGradient>
                </defs>
                <ellipse cx="100" cy="112" rx="96" ry="90" fill="#000" opacity="0.28" />
                <circle cx="100" cy="100" r="96" fill="#f6ead6" />
                <circle cx="100" cy="100" r="96" fill="none" stroke="#fff" strokeOpacity="0.7" strokeWidth="1.5" />
                <circle cx="100" cy="100" r="72" fill="url(#plate-in)" />
                <circle cx="100" cy="100" r="72" fill="none" stroke="#e2c89c" strokeWidth="1.5" />
                <circle cx="100" cy="100" r="86" fill="none" stroke="#e8d4ac" strokeWidth="1" strokeDasharray="2 5" />
              </svg>
            </div>

            <div
              className="nx-deco"
              style={
                plate.length === 0
                  ? { left: lay.cx - lay.pr * 0.3, top: lay.cy - lay.pr * 0.32, width: lay.pr * 0.6 }
                  : { left: lay.cx + lay.pr * 0.55, top: lay.cy + lay.pr * 0.5, width: lay.pr * 0.38 }
              }
            >
              <Mascot size="100%" mood={mood} />
            </div>

            {!dropped && (
              <div className="nx-hint nx-display" style={lay.mobile ? { left: lay.cx + lay.pr * 0.4, top: lay.cy + lay.pr + 6 } : { left: lay.cx + lay.pr * 0.5, top: lay.cy - lay.pr - 62 }}>
                <svg viewBox="0 0 90 56" width="68" height="42" aria-hidden="true">
                  <path d="M6 6C34 2 62 14 70 42" stroke="#ffe14d" strokeWidth="3.2" fill="none" strokeLinecap="round" />
                  <path d="M58 38L71 46L76 30" stroke="#ffe14d" strokeWidth="3.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span>drag food here</span>
              </div>
            )}
          </>
        )}

        {lay &&
          foods.map((food, i) => {
            const size = lay.r * 2.3;
            return (
              <button
                key={food.id}
                type="button"
                data-food={i}
                className="nx-food"
                aria-label={`${food.label}: ${plate.includes(i) ? "remove from plate" : "add to plate"}`}
                aria-pressed={plate.includes(i)}
                onKeyDown={(e) => onKeyFood(e, i)}
                ref={(el) => {
                  if (bodies.current[i]) bodies.current[i].el = el;
                }}
                style={{ width: size, height: size, transform: bodies.current[i] ? `translate3d(${bodies.current[i].x - lay.r * 1.15}px, ${bodies.current[i].y - lay.r * 1.15}px, 0)` : "translate3d(-200px,-200px,0)" }}
              >
                <FoodArt label={food.label} size={size} />
                <span className="nx-food-tip">{food.label}</span>
              </button>
            );
          })}
      </div>

      <div className="nx-hero-ui">
        <div className="nx-gauges" role="group" aria-label="Nutrients on the plate, per 100 g portions">
          {GAUGES.map((g, gi) => (
            <div
              key={g.key}
              className="nx-gauge"
              style={{ "--c": g.color }}
              ref={(el) => {
                gaugeEls.current[gi] = el ? { root: el, num: el.querySelector("[data-num]"), bar: el.querySelector("[data-bar]") } : null;
              }}
              title={`Real USDA values summed per 100 g portion. Bar = share of the FDA Daily Value (${g.dv} ${g.unit}).`}
            >
              <span className="nx-gauge-label">{g.label}</span>
              <span className="nx-gauge-val nx-display">
                <b data-num>0</b>
                <small>{g.unit}</small>
              </span>
              <span className="nx-gauge-track">
                <i data-bar />
              </span>
            </div>
          ))}
        </div>
        <div className="nx-askrow">
          <form className="nx-ask" onSubmit={submit}>
            <label htmlFor="hero-q" className="sr-only">
              Ask NutriX anything
            </label>
            <input
              id="hero-q"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              maxLength={500}
              placeholder="Ask NutriX anything…"
              autoComplete="off"
            />
            <button type="submit" aria-label="Ask NutriX">
              Ask <span aria-hidden="true">→</span>
            </button>
          </form>
          <button type="button" className="nx-clear" onClick={clearPlate} disabled={plate.length === 0}>
            Clear plate
          </button>
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {summary}
      </p>
    </section>
  );
}

// resolve overlaps between free foods (cheap O(n^2); n = 40)
function separate(list, L, dt = 1) {
  const rr = L.r * 1.75;
  for (let a = 0; a < list.length; a++) {
    const A = list[a];
    if (A.mode !== "free") continue;
    for (let c = a + 1; c < list.length; c++) {
      const B = list[c];
      if (B.mode !== "free") continue;
      const dx = B.x - A.x;
      const dy = B.y - A.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < rr * rr && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        const push = ((rr - d) / d) * 0.5 * Math.min(1, 0.5 * dt + 0.3);
        A.x -= dx * push * 0.5;
        A.y -= dy * push * 0.5;
        B.x += dx * push * 0.5;
        B.y += dy * push * 0.5;
        const nx = dx / d;
        const ny = dy / d;
        const rel = (B.vx - A.vx) * nx + (B.vy - A.vy) * ny;
        if (rel < 0) {
          A.vx += nx * rel * 0.5;
          A.vy += ny * rel * 0.5;
          B.vx -= nx * rel * 0.5;
          B.vy -= ny * rel * 0.5;
        }
      }
    }
  }
}
