"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import FoodArt from "./FoodArt";
import { clamp, fmt, pop, useGraph, useInView, useReducedMotion } from "./data";

const GOAL_COLORS = ["#1a0805", "#1a0805", "#1a0805", "#1a0805", "#1a0805", "#1a0805"];
const VITAMINS = /vitamin|folate/;
const MINERALS = /calcium|iron|magnesium|potassium|zinc/;

function nutrientTone(id) {
  if (VITAMINS.test(id)) return { fill: "#5b2a86", text: "#fff6e6" };
  if (MINERALS.test(id)) return { fill: "#ff4a2b", text: "#1a0805" };
  return { fill: "#d6246e", text: "#fff6e6" };
}

/** Pick the foods richest in a set of nutrients using the real CONTAINS links (amount + percentile). */
function richestFoods(graph, nutrientIds, perNutrient = 3, cap = 10) {
  const picked = [];
  for (const nid of nutrientIds) {
    const ranked = graph.links
      .filter((l) => l.type === "CONTAINS" && l.target === nid)
      .sort((a, b) => (b.percentile ?? 0) - (a.percentile ?? 0) || b.amount - a.amount)
      .slice(0, perNutrient);
    for (const l of ranked) if (!picked.includes(l.source)) picked.push(l.source);
  }
  return picked.slice(0, cap);
}

export default function GraphScene() {
  const graph = useGraph();
  const reduced = useReducedMotion();
  const [rootRef, inView] = useInView("120px");
  const svgRef = useRef(null);
  const [size, setSize] = useState({ W: 1200, H: 800 });
  const [selected, setSelected] = useState(null); // node id of goal or nutrient
  const [tip, setTip] = useState(null); // {id, x, y}
  const [ready, setReady] = useState(false);

  const sim = useRef({ nodes: [], links: [], byId: new Map(), awake: true });
  const selRef = useRef(null);
  const sizeRef = useRef(size);
  const inViewRef = useRef(false);
  const dragRef = useRef(null);
  const reducedRef = useRef(false);
  const nodeEls = useRef(new Map());
  const lineEls = useRef([]);
  inViewRef.current = inView;
  reducedRef.current = reduced;
  sizeRef.current = size;
  selRef.current = selected;

  // which nodes belong to the current selection (goal -> nutrients -> richest foods)
  const active = useMemo(() => {
    if (!graph || !selected) return null;
    let nutrients;
    let goals = [];
    if (selected.startsWith("goal:")) {
      goals = [selected];
      nutrients = graph.links.filter((l) => l.type === "SUPPORTS" && l.target === selected).map((l) => l.source);
    } else {
      nutrients = [selected];
      goals = graph.links.filter((l) => l.type === "SUPPORTS" && l.source === selected).map((l) => l.target);
    }
    const foods = richestFoods(graph, nutrients, selected.startsWith("goal:") ? 3 : 8, selected.startsWith("goal:") ? 10 : 8);
    return { goals, nutrients, foods, all: new Set([...goals, ...nutrients, ...foods]) };
  }, [graph, selected]);
  const activeRef = useRef(null);
  activeRef.current = active;

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setSize({ W: r.width, H: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [rootRef]);

  const mobile = size.W < 760;
  const sizes = mobile ? { goal: 38, nutrient: 21, food: 21 } : { goal: 56, nutrient: 31, food: 31 };

  // build the simulation once the real graph is loaded
  useEffect(() => {
    if (!graph) return;
    const { W, H } = sizeRef.current;
    const nodes = [];
    graph.goals.forEach((n, i) => nodes.push({ id: n.id, kind: "goal", n, i }));
    graph.nutrients.forEach((n, i) => nodes.push({ id: n.id, kind: "nutrient", n, i }));
    graph.foods.forEach((n, i) => nodes.push({ id: n.id, kind: "food", n, i }));
    nodes.forEach((nd, k) => {
      const a = (k / nodes.length) * Math.PI * 2 * 3.7;
      const rad = nd.kind === "goal" ? 0.15 : nd.kind === "nutrient" ? 0.5 : 0.9;
      nd.x = W / 2 + Math.cos(a) * rad * W * 0.4;
      nd.y = H * 0.56 + Math.sin(a) * rad * H * 0.38;
      nd.vx = 0;
      nd.vy = 0;
      nd.alpha = 1;
      nd.pinned = false;
    });
    const byId = new Map(nodes.map((nd) => [nd.id, nd]));
    const links = graph.links.map((l) => ({ ...l, a: byId.get(l.source), b: byId.get(l.target) })).filter((l) => l.a && l.b);
    sim.current = { nodes, links, byId, awake: true };
    if (reducedRef.current) for (let i = 0; i < 260; i++) tick(1);
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph]);

  function radiusOf(nd) {
    const s = sizeRef.current.W < 760 ? { goal: 38, nutrient: 21, food: 21 } : { goal: 56, nutrient: 31, food: 31 };
    return s[nd.kind];
  }

  function tick(dt) {
    const { nodes, links } = sim.current;
    const { W, H } = sizeRef.current;
    const act = activeRef.current;
    const sel = selRef.current;
    const cx = W / 2;
    const cy = H * 0.56;
    const rx = W * (W < 760 ? 0.42 : 0.4);
    const ry = H * (W < 760 ? 0.36 : 0.38);

    for (const nd of nodes) {
      const inSel = act?.all.has(nd.id);
      nd.ta = act && !inSel ? 0.16 : 1;
      nd.alpha += (nd.ta - nd.alpha) * 0.15 * dt;
      if (nd.pinned) continue;
      // radial target (a solar system: goals inside, nutrients middle, foods outside)
      let target;
      if (!act) target = nd.kind === "goal" ? (W < 760 ? 0.38 : 0.3) : nd.kind === "nutrient" ? 0.64 : 0.94;
      else if (!inSel) target = 1.02;
      else if (nd.id === sel) target = 0.02;
      else if (nd.kind === "goal") target = 0.14;
      else if (nd.kind === "nutrient") target = sel?.startsWith("nutrient:") ? 0.02 : 0.36;
      else target = sel?.startsWith("nutrient:") ? 0.55 : 0.7;
      const ux = (nd.x - cx) / rx;
      const uy = (nd.y - cy) / ry;
      const ur = Math.hypot(ux, uy) || 0.001;
      const pull = (target - ur) * 0.05 * dt;
      nd.vx += (ux / ur) * pull * rx;
      nd.vy += (uy / ur) * pull * ry;
    }

    for (const l of links) {
      const dx = l.b.x - l.a.x;
      const dy = l.b.y - l.a.y;
      const d = Math.hypot(dx, dy) || 0.001;
      const isAct = act && act.all.has(l.a.id) && act.all.has(l.b.id);
      const rest = (isAct ? (l.type === "SUPPORTS" ? 130 : 160) : 240) * (W < 760 ? 0.5 : 1);
      const k = (isAct ? 0.012 : 0.0007) * dt;
      const f = (d - rest) * k;
      const fx = (dx / d) * f;
      const fy = (dy / d) * f;
      if (!l.a.pinned) { l.a.vx += fx; l.a.vy += fy; }
      if (!l.b.pinned) { l.b.vx -= fx; l.b.vy -= fy; }
    }

    for (let i = 0; i < nodes.length; i++) {
      const A = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const B = nodes[j];
        const dx = B.x - A.x;
        const dy = B.y - A.y;
        const d2 = dx * dx + dy * dy + 0.01;
        const min = (radiusOf(A) + radiusOf(B)) * 1.25;
        if (d2 < min * min * 2.2) {
          const d = Math.sqrt(d2);
          const f = ((min * 1.5) / d - 0.6) * 0.8 * dt;
          if (f > 0) {
            const fx = (dx / d) * f;
            const fy = (dy / d) * f;
            if (!A.pinned) { A.vx -= fx; A.vy -= fy; }
            if (!B.pinned) { B.vx += fx; B.vy += fy; }
          }
        }
      }
    }

    let energy = 0;
    const damp = Math.pow(0.84, dt);
    for (const nd of nodes) {
      if (nd.pinned) continue;
      nd.vx *= damp;
      nd.vy *= damp;
      nd.x += nd.vx * dt;
      nd.y += nd.vy * dt;
      const r = radiusOf(nd);
      nd.x = clamp(nd.x, r + 6, W - r - 6);
      // keep the headline and chips clear
      const headW = W < 760 ? W : 640;
      const topPad = nd.x - r < headW ? (W < 760 ? 330 : 330) : 70;
      nd.y = clamp(nd.y, r + topPad, H - r - 8);
      energy += Math.abs(nd.vx) + Math.abs(nd.vy);
    }
    return energy;
  }

  function render() {
    const { nodes, links } = sim.current;
    const act = activeRef.current;
    nodes.forEach((nd) => {
      const el = nodeEls.current.get(nd.id);
      if (!el) return;
      el.setAttribute("transform", `translate(${nd.x.toFixed(1)} ${nd.y.toFixed(1)})`);
      el.style.opacity = nd.alpha.toFixed(2);
    });
    links.forEach((l, i) => {
      const el = lineEls.current[i];
      if (!el) return;
      el.setAttribute("x1", l.a.x.toFixed(1));
      el.setAttribute("y1", l.a.y.toFixed(1));
      el.setAttribute("x2", l.b.x.toFixed(1));
      el.setAttribute("y2", l.b.y.toFixed(1));
      const on = act && act.all.has(l.a.id) && act.all.has(l.b.id);
      el.style.opacity = on ? 0.95 : act ? 0.05 : 0.2;
      el.style.strokeWidth = on ? 3.5 : 1.6;
    });
  }

  // animation loop (sleeps when settled; paused off-screen)
  useEffect(() => {
    let frame;
    let last = performance.now();
    let calm = 0;
    const loop = (now) => {
      frame = requestAnimationFrame(loop);
      const dt = clamp((now - last) / 16.667, 0.2, 2);
      last = now;
      if (!inViewRef.current || !sim.current.nodes.length) return;
      if (reducedRef.current && !dragRef.current && calm > 30 && !sim.current.awake) return;
      const e = tick(dt);
      render();
      calm = e < 0.05 * sim.current.nodes.length && !dragRef.current ? calm + 1 : 0;
      if (!dragRef.current) sim.current.awake = calm < 30;
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    sim.current.awake = true;
    if (reducedRef.current && sim.current.nodes.length) {
      for (let i = 0; i < 220; i++) tick(1);
      render();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, size]);

  // ---- pointer interaction ----
  function local(e) {
    const r = svgRef.current.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function onDown(e) {
    const g = e.target.closest("[data-node]");
    if (!g) return;
    const nd = sim.current.byId.get(g.dataset.node);
    const p = local(e);
    dragRef.current = { nd, ox: nd.x - p.x, oy: nd.y - p.y, sx: p.x, sy: p.y, moved: 0, hist: [{ t: performance.now(), x: p.x, y: p.y }] };
    nd.pinned = true;
    nd.vx = 0;
    nd.vy = 0;
    g.setPointerCapture?.(e.pointerId);
    sim.current.awake = true;
  }
  function onMove(e) {
    const d = dragRef.current;
    if (!d) return;
    const p = local(e);
    d.moved = Math.max(d.moved, Math.hypot(p.x - d.sx, p.y - d.sy));
    d.nd.x = p.x + d.ox;
    d.nd.y = p.y + d.oy;
    const now = performance.now();
    d.hist.push({ t: now, x: p.x, y: p.y });
    while (d.hist.length > 2 && now - d.hist[0].t > 90) d.hist.shift();
    setTip(null);
  }
  function onUp(e) {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    const nd = d.nd;
    nd.pinned = false;
    const nowT = performance.now();
    const h = d.hist.filter((s) => nowT - s.t <= 90);
    if (h.length >= 2) {
      const span = Math.max(16, h[h.length - 1].t - h[0].t);
      nd.vx = clamp(((h[h.length - 1].x - h[0].x) / span) * 16.667, -30, 30);
      nd.vy = clamp(((h[h.length - 1].y - h[0].y) / span) * 16.667, -30, 30);
    }
    if (d.moved < 6) {
      const p = local(e);
      if (nd.kind === "food") {
        setTip({ id: nd.id, x: p.x, y: p.y });
      } else {
        pop(nd.kind === "goal" ? 440 : 520, 0.12, "triangle");
        setSelected((cur) => (cur === nd.id ? null : nd.id));
      }
    }
  }
  function onBackground(e) {
    if (e.target === svgRef.current) {
      setSelected(null);
      setTip(null);
    }
  }
  function hover(e, id) {
    if (dragRef.current) return;
    const p = local(e);
    setTip({ id, x: p.x, y: p.y });
  }

  const tipNode = tip ? sim.current.byId.get(tip.id) : null;
  const tipLines = useMemo(() => {
    if (!tipNode || !graph) return null;
    const n = tipNode.n;
    if (tipNode.kind === "food") {
      let rows = graph.links.filter((l) => l.type === "CONTAINS" && l.source === n.id);
      if (active) {
        const rel = rows.filter((l) => active.nutrients.includes(l.target));
        if (rel.length) rows = rel;
      }
      rows = rows.sort((a, b) => (b.percentile ?? 0) - (a.percentile ?? 0)).slice(0, 4);
      return {
        title: n.name,
        sub: `FDC ${n.fdc_id} · per 100 g`,
        rows: rows.map((l) => [graph.byId.get(l.target)?.label, `${fmt(l.amount, 2)} ${l.unit ?? ""}`]),
      };
    }
    if (tipNode.kind === "nutrient") {
      const goal = graph.links.find((l) => l.type === "SUPPORTS" && l.source === n.id);
      return { title: n.label, sub: `measured in ${n.unit}`, text: goal?.basis };
    }
    return { title: n.name, sub: null, text: n.detail };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tip?.id, graph, active]);

  const goalChips = graph?.goals ?? [];

  return (
    <section ref={rootRef} id="graph" className="nx-scene nx-graph-scene" data-tone="saffron" data-scene aria-label="The knowledge graph, drag the nodes">
      <div className="nx-graph-head">
        <h2 className="nx-h2">
          Grab <em>everything.</em>
        </h2>
        <ul className="nx-chips nx-goal-chips">
          {goalChips.map((g) => (
            <li key={g.id}>
              <button type="button" aria-pressed={selected === g.id} onClick={() => setSelected((c) => (c === g.id ? null : g.id))}>
                {g.label}
              </button>
            </li>
          ))}
        </ul>
      </div>

      <svg
        ref={svgRef}
        className="nx-graph-svg"
        width={size.W}
        height={size.H}
        viewBox={`0 0 ${size.W} ${size.H}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onClick={onBackground}
        onPointerLeave={() => !dragRef.current && setTip(null)}
      >
 {ready && (<>
        <g className="nx-links" fill="none" stroke="#1a0805" strokeLinecap="round">
          {sim.current.links.map((l, i) => (
            <line key={`${l.source}-${l.target}`} ref={(el) => (lineEls.current[i] = el)} strokeDasharray={l.type === "SUPPORTS" ? "none" : "1 6"} />
          ))}
        </g>
        {sim.current.nodes.map((nd) => {
          const n = nd.n;
          if (nd.kind === "goal") {
            return (
              <g key={nd.id} data-node={nd.id} ref={(el) => el && nodeEls.current.set(nd.id, el)} className="nx-node goal" onPointerEnter={(e) => hover(e, nd.id)}>
                <circle r={sizes.goal} fill={GOAL_COLORS[nd.i % GOAL_COLORS.length]} stroke="#fff6e6" strokeWidth="4" />
                <foreignObject x={-sizes.goal} y={-sizes.goal} width={sizes.goal * 2} height={sizes.goal * 2} pointerEvents="none">
                  <div className="nx-node-label goal-label">{n.label}</div>
                </foreignObject>
              </g>
            );
          }
          if (nd.kind === "nutrient") {
            const tone = nutrientTone(n.id);
            return (
              <g key={nd.id} data-node={nd.id} ref={(el) => el && nodeEls.current.set(nd.id, el)} className="nx-node nutrient" onPointerEnter={(e) => hover(e, nd.id)}>
                <circle r={sizes.nutrient} fill={tone.fill} stroke="#1a0805" strokeWidth="2.5" />
                <foreignObject x={-sizes.nutrient} y={-sizes.nutrient} width={sizes.nutrient * 2} height={sizes.nutrient * 2} pointerEvents="none">
                  <div className="nx-node-label" style={{ color: tone.text, fontSize: Math.max(7, Math.min(11, (sizes.nutrient * 2 - 6) / (Math.max(...n.label.split(" ").map((w) => w.length)) * 0.62))) }}>
                    {n.label}
                  </div>
                </foreignObject>
              </g>
            );
          }
          return (
            <g key={nd.id} data-node={nd.id} ref={(el) => el && nodeEls.current.set(nd.id, el)} className="nx-node food" onPointerEnter={(e) => hover(e, nd.id)}>
              <circle r={sizes.food} fill="transparent" />
              <g transform={`translate(${-sizes.food * 1.1} ${-sizes.food * 1.1})`} pointerEvents="none">
                <FoodArt label={n.label} size={sizes.food * 2.2} />
              </g>
            </g>
          );
        })}
      </>)}
      </svg>

      {tip && tipLines && (
        <div className="nx-tip" style={{ left: clamp(tip.x + 18, 8, size.W - 260), top: clamp(tip.y + 18, 8, size.H - 150) }} role="status">
          <b>{tipLines.title}</b>
          {tipLines.sub && <span>{tipLines.sub}</span>}
          {tipLines.rows?.map(([k, v]) => (
            <p key={k}>
              <i>{k}</i> {v}
            </p>
          ))}
          {tipLines.text && <p className="nx-tip-text">{tipLines.text}</p>}
        </div>
      )}
    </section>
  );
}
