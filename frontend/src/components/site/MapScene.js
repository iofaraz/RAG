"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { locateOnMap } from "@/services/api";
import { loadMap, pop, useReducedMotion } from "./data";

const COLORS = ["#ff6a55", "#3ccf6e", "#ffb21f", "#fff1b8", "#ff4f9a", "#4fb8ff", "#d99a5b", "#ff9fd8", "#5ce1e6", "#b98cff", "#ffe14d", "#a8e6a1", "#9a8a80"];
const GRID = 20; // spatial hash cell (data units)
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function quantile(sorted, q) {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))))];
}

export default function MapScene() {
  const reduced = useReducedMotion();
  const reducedRef = useRef(false);
  reducedRef.current = reduced;
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [hover, setHover] = useState(null); // {i, x, y}
  const [engaged, setEngaged] = useState(false);
  const [query, setQuery] = useState("");
  const [loc, setLoc] = useState({ state: "idle" }); // idle | loading | done | error
  const [pin, setPin] = useState(null);

  const view = useRef({ cx: 500, cy: 500, k: 1 });
  const dims = useRef({ W: 1000, H: 700, dpr: 1, fit: 0.7 });
  const anim = useRef(null);
  const frame = useRef(0);
  const dragging = useRef(null);
  const pointers = useRef(new Map());
  const hoverRef = useRef(-1);
  const pinRef = useRef(null);
  const labelEls = useRef([]);
  const pinEl = useRef(null);
  const neighEls = useRef([]);
  const engagedRef = useRef(false);
  engagedRef.current = engaged;
  pinRef.current = pin;

  useEffect(() => {
    let live = true;
    loadMap().then((d) => live && setData(d)).catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);

  // derived structures: per-group index lists, a spatial hash for hover, cluster centroids + boxes
  const derived = useMemo(() => {
    if (!data) return null;
    const n = data.ids.length;
    const groupIdx = data.groups.map(() => []);
    const cells = new Map();
    for (let i = 0; i < n; i++) {
      groupIdx[data.g[i]]?.push(i);
      const key = Math.floor(data.x[i] / GRID) * 1000 + Math.floor(data.y[i] / GRID);
      const cell = cells.get(key);
      if (cell) cell.push(i);
      else cells.set(key, [i]);
    }
    const clusters = groupIdx.map((idx, g) => {
      const xs = idx.map((i) => data.x[i]).sort((a, b) => a - b);
      const ys = idx.map((i) => data.y[i]).sort((a, b) => a - b);
      return {
        g,
        name: data.groups[g],
        x: quantile(xs, 0.5),
        y: quantile(ys, 0.5),
        box: [quantile(xs, 0.08), quantile(ys, 0.08), quantile(xs, 0.92), quantile(ys, 0.92)],
        count: idx.length,
      };
    });
    return { n, groupIdx, cells, clusters };
  }, [data]);
  const derivedRef = useRef(null);
  derivedRef.current = derived;
  const dataRef = useRef(null);
  dataRef.current = data;

  const toScreen = (x, y) => {
    const { W, H } = dims.current;
    const v = view.current;
    return [(x - v.cx) * v.k + W / 2, (y - v.cy) * v.k + H / 2];
  };

  function requestDraw() {
    if (!frame.current) frame.current = requestAnimationFrame(draw);
  }

  function draw(now) {
    frame.current = 0;
    const canvas = canvasRef.current;
    const d = dataRef.current;
    const dv = derivedRef.current;
    if (!canvas || !d || !dv) return;
    const { W, H, dpr, fit } = dims.current;
    let keep = false;

    // view animation
    const a = anim.current;
    if (a) {
      const t = Math.min(1, (now - a.t0) / a.dur);
      const e = a.dur ? ease(t) : 1;
      view.current = {
        cx: a.from.cx + (a.to.cx - a.from.cx) * e,
        cy: a.from.cy + (a.to.cy - a.from.cy) * e,
        k: a.from.k * Math.pow(a.to.k / a.from.k, e),
      };
      if (t >= 1) anim.current = null;
      else keep = true;
    }
    const v = view.current;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";
    const zoom = v.k / fit;
    const s = Math.min(8, Math.max(2.2, 2.2 + Math.log2(Math.max(1, zoom)) * 1.1));
    const ox = W / 2 - v.cx * v.k;
    const oy = H / 2 - v.cy * v.k;
    dv.groupIdx.forEach((idx, g) => {
      ctx.fillStyle = COLORS[g % COLORS.length];
      ctx.globalAlpha = 0.85;
      if (s >= 3) {
        ctx.beginPath();
        for (const i of idx) {
          const sx = d.x[i] * v.k + ox;
          const sy = d.y[i] * v.k + oy;
          if (sx < -8 || sy < -8 || sx > W + 8 || sy > H + 8) continue;
          ctx.moveTo(sx + s / 2, sy);
          ctx.arc(sx, sy, s / 2, 0, 6.2832);
        }
        ctx.fill();
      } else {
        for (const i of idx) {
          const sx = d.x[i] * v.k + ox;
          const sy = d.y[i] * v.k + oy;
          if (sx < -4 || sy < -4 || sx > W + 4 || sy > H + 4) continue;
          ctx.fillRect(sx - s / 2, sy - s / 2, s, s);
        }
      }
    });
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";

    // hovered point
    const hi = hoverRef.current;
    if (hi >= 0) {
      const [sx, sy] = toScreen(d.x[hi], d.y[hi]);
      ctx.beginPath();
      ctx.arc(sx, sy, s / 2 + 5, 0, 6.2832);
      ctx.strokeStyle = "#fff6e6";
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // pin lines + pin overlay
    const p = pinRef.current;
    const stillMotion = reducedRef.current;
    let dropT = 1;
    if (p) {
      dropT = stillMotion ? 1 : Math.min(1, (now - p.t0) / 900);
      if (dropT < 1) keep = true;
      const lineT = stillMotion ? 1 : Math.min(1, Math.max(0, (now - p.t0 - 700) / 700));
      if (lineT < 1) keep = true;
      const [px, py] = toScreen(p.x, p.y);
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#ffe14d";
      ctx.setLineDash([6, 6]);
      p.neighbours.forEach((nb) => {
        const [nx, ny] = toScreen(nb.x, nb.y);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + (nx - px) * lineT, py + (ny - py) * lineT);
        ctx.stroke();
      });
      ctx.setLineDash([]);
      p.neighbours.forEach((nb) => {
        const [nx, ny] = toScreen(nb.x, nb.y);
        ctx.beginPath();
        ctx.arc(nx, ny, 6, 0, 6.2832);
        ctx.fillStyle = "#ffe14d";
        ctx.globalAlpha = lineT;
        ctx.fill();
        ctx.globalAlpha = 1;
      });
      // pin: falls from above with a bounce
      const bounce = dropT < 1 ? (1 - ease(dropT)) * 420 + Math.sin(dropT * 18) * (1 - dropT) * 26 * (dropT > 0.55 ? 1 : 0) : 0;
      if (pinEl.current) {
        pinEl.current.style.transform = `translate3d(${px}px, ${py - Math.abs(bounce)}px, 0)`;
        pinEl.current.style.opacity = "1";
      }
      neighEls.current.forEach((el, i) => {
        const nb = p.neighbours[i];
        if (!el || !nb) return;
        const [nx, ny] = toScreen(nb.x, nb.y);
        el.style.transform = `translate3d(${nx + 8}px, ${ny - 10}px, 0)`;
        el.style.opacity = lineT > 0.95 ? "1" : "0";
      });
    } else if (pinEl.current) {
      pinEl.current.style.opacity = "0";
    }

    // cluster labels: biggest clusters win; a label that would overlap one already placed waits until you zoom in
    const showLabels = zoom < 4.5;
    const placed = [];
    const order = dv.clusters.map((c, i) => i).sort((a, b) => dv.clusters[b].count - dv.clusters[a].count);
    order.forEach((i) => {
      const c = dv.clusters[i];
      const el = labelEls.current[i];
      if (!el) return;
      const [sx, sy] = toScreen(c.x, c.y);
      const w = el.offsetWidth || c.name.length * 11;
      const h = el.offsetHeight || 30;
      const box = [sx - w / 2, sy - h / 2, sx + w / 2, sy + h / 2];
      const clash = placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]);
      const visible = showLabels && !clash;
      if (visible) placed.push(box);
      el.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -50%)`;
      el.style.opacity = visible ? "1" : "0";
      el.style.pointerEvents = visible ? "auto" : "none";
    });

    if (keep) requestDraw();
  }

  function setView(next, dur = 800) {
    const fit = dims.current.fit;
    const to = {
      cx: Math.min(1100, Math.max(-100, next.cx)),
      cy: Math.min(1100, Math.max(-100, next.cy)),
      k: Math.min(fit * 60, Math.max(fit * 0.8, next.k)),
    };
    if (dur === 0 || reducedRef.current) {
      view.current = to;
      anim.current = null;
    } else {
      anim.current = { from: { ...view.current }, to, t0: performance.now(), dur };
    }
    requestDraw();
  }

  function flyToCluster(c) {
    const { W, H } = dims.current;
    const [x0, y0, x1, y1] = c.box;
    const bw = Math.max(40, x1 - x0);
    const bh = Math.max(40, y1 - y0);
    setView({ cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, k: Math.min(W / (bw * 1.5), H / (bh * 1.5)) });
    pop(480, 0.1, "triangle");
  }

  // size + first fit
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const fit = (Math.min(r.width, r.height) / 1000) * 0.9;
      const first = !dims.current.ready;
      dims.current = { W: r.width, H: r.height, dpr, fit, ready: true };
      const c = canvasRef.current;
      if (c) {
        c.width = Math.round(r.width * dpr);
        c.height = Math.round(r.height * dpr);
      }
      if (first) view.current = { cx: 500, cy: 500, k: fit };
      requestDraw();
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  useEffect(() => {
    requestDraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, pin]);

  // wheel: pinch (ctrl) always zooms; plain wheel zooms once the visitor has clicked into the map
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      if (!(e.ctrlKey || e.metaKey || engagedRef.current)) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  function zoomAt(px, py, factor) {
    const { W, H, fit } = dims.current;
    const v = view.current;
    const k = Math.min(fit * 60, Math.max(fit * 0.8, v.k * factor));
    // keep the data point under the cursor fixed
    const dx = (px - W / 2) / v.k + v.cx;
    const dy = (py - H / 2) / v.k + v.cy;
    anim.current = null;
    view.current = { k, cx: dx - (px - W / 2) / k, cy: dy - (py - H / 2) / k };
    requestDraw();
  }

  function findNear(px, py) {
    const d = dataRef.current;
    const dv = derivedRef.current;
    if (!d || !dv) return -1;
    const { W, H } = dims.current;
    const v = view.current;
    const x = (px - W / 2) / v.k + v.cx;
    const y = (py - H / 2) / v.k + v.cy;
    const rad = 12 / v.k;
    let best = -1;
    let bd = rad * rad;
    const cx0 = Math.floor((x - rad) / GRID);
    const cx1 = Math.floor((x + rad) / GRID);
    const cy0 = Math.floor((y - rad) / GRID);
    const cy1 = Math.floor((y + rad) / GRID);
    for (let a = cx0; a <= cx1; a++) {
      for (let b = cy0; b <= cy1; b++) {
        const cell = dv.cells.get(a * 1000 + b);
        if (!cell) continue;
        for (const i of cell) {
          const dd = (d.x[i] - x) ** 2 + (d.y[i] - y) ** 2;
          if (dd < bd) {
            bd = dd;
            best = i;
          }
        }
      }
    }
    return best;
  }

  function onDown(e) {
    const r = canvasRef.current.getBoundingClientRect();
    pointers.current.set(e.pointerId, { x: e.clientX - r.left, y: e.clientY - r.top });
    canvasRef.current.setPointerCapture?.(e.pointerId);
    setEngaged(true);
    anim.current = null;
    if (pointers.current.size === 1) {
      dragging.current = { x: e.clientX, y: e.clientY, cx: view.current.cx, cy: view.current.cy, moved: 0 };
    } else {
      const [a, b] = [...pointers.current.values()];
      dragging.current = { pinch: Math.hypot(a.x - b.x, a.y - b.y), k: view.current.k };
    }
  }
  function onMove(e) {
    const r = canvasRef.current.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: px, y: py });
    const d = dragging.current;
    if (d && pointers.current.size >= 2 && d.pinch) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, (dist / d.pinch) * (d.k / view.current.k));
      return;
    }
    if (d && !d.pinch) {
      d.moved = Math.max(d.moved, Math.hypot(e.clientX - d.x, e.clientY - d.y));
      const k = view.current.k;
      view.current = { ...view.current, cx: d.cx - (e.clientX - d.x) / k, cy: d.cy - (e.clientY - d.y) / k };
      hoverRef.current = -1;
      if (hover) setHover(null);
      requestDraw();
      return;
    }
    if (e.pointerType === "touch") return;
    const i = findNear(px, py);
    if (i !== hoverRef.current) {
      hoverRef.current = i;
      setHover(i >= 0 ? { i, x: px, y: py } : null);
      requestDraw();
    } else if (i >= 0) {
      setHover({ i, x: px, y: py });
    }
  }
  function onUp(e) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) dragging.current = null;
    else if (pointers.current.size === 1) {
      const [p] = [...pointers.current.values()];
      dragging.current = { x: p.x, y: p.y, cx: view.current.cx, cy: view.current.cy, moved: 99 };
    }
  }
  function onKey(e) {
    const { fit } = dims.current;
    const v = view.current;
    const step = 60 / v.k;
    if (e.key === "ArrowLeft") setView({ ...v, cx: v.cx - step }, 150);
    else if (e.key === "ArrowRight") setView({ ...v, cx: v.cx + step }, 150);
    else if (e.key === "ArrowUp") setView({ ...v, cy: v.cy - step }, 150);
    else if (e.key === "ArrowDown") setView({ ...v, cy: v.cy + step }, 150);
    else if (e.key === "+" || e.key === "=") setView({ ...v, k: v.k * 1.5 }, 200);
    else if (e.key === "-") setView({ ...v, k: v.k / 1.5 }, 200);
    else if (e.key === "0") setView({ cx: 500, cy: 500, k: fit }, 500);
    else return;
    e.preventDefault();
  }

  async function dropQuestion(e) {
    e.preventDefault();
    const q = query.trim();
    if (!q || loc.state === "loading") return;
    setLoc({ state: "loading" });
    try {
      const r = await locateOnMap(q);
      const neighbours = (r.neighbours ?? []).slice(0, 5);
      setPin({ q, x: r.x, y: r.y, neighbours, t0: performance.now() });
      setLoc({ state: "done" });
      setEngaged(true);
      pop(300, 0.2, "sine", 0.08);
      const { W, H, fit } = dims.current;
      // frame the pin together with its neighbours
      const xs = [r.x, ...neighbours.map((n) => n.x)];
      const ys = [r.y, ...neighbours.map((n) => n.y)];
      const bw = Math.max(30, Math.max(...xs) - Math.min(...xs));
      const bh = Math.max(30, Math.max(...ys) - Math.min(...ys));
      setView({ cx: (Math.max(...xs) + Math.min(...xs)) / 2, cy: (Math.max(...ys) + Math.min(...ys)) / 2, k: Math.min(fit * 30, W / (bw * 2.4), H / (bh * 2.8)) }, 900);
    } catch {
      setLoc({ state: "error" });
    }
  }

  const hovered = hover && data ? data.names[hover.i] : null;

  return (
    <section id="map" className="nx-scene nx-map-scene" data-tone="dark" data-scene aria-label="Map of 13,694 foods">
      <div className="nx-map-head">
        <h2 className="nx-h2">
          13,694 foods. <em>One map.</em>
        </h2>
        <p className="nx-sub">Similar foods land close together.</p>
      </div>

      <div ref={wrapRef} className="nx-map-wrap">
        {failed ? (
          <p className="nx-map-fail nx-display">The map didn&rsquo;t load. Reload the page.</p>
        ) : (
          <canvas
            ref={canvasRef}
            className="nx-map-canvas"
            tabIndex={0}
            role="application"
            aria-label="Embedding map of USDA foods. Drag to pan, scroll or pinch to zoom, arrow keys to move, plus and minus to zoom."
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onPointerLeave={() => {
              hoverRef.current = -1;
              setHover(null);
              setEngaged(false);
              requestDraw();
            }}
            onKeyDown={onKey}
          />
        )}

        {derived?.clusters.map((c, i) => (
          <button
            key={c.name}
            ref={(el) => (labelEls.current[i] = el)}
            type="button"
            className="nx-cluster nx-display"
            style={{ "--c": COLORS[i % COLORS.length] }}
            onClick={() => flyToCluster(c)}
          >
            {c.name}
          </button>
        ))}

        {pin && (
          <>
            <div ref={pinEl} className="nx-pin" style={{ opacity: 0 }}>
              <span className="nx-pin-q">{pin.q}</span>
              <svg viewBox="0 0 40 52" width="40" height="52" aria-hidden="true">
                <path d="M20 50C20 50 4 32 4 18a16 16 0 0132 0c0 14-16 32-16 32Z" fill="#ff4a2b" stroke="#fff6e6" strokeWidth="3" />
                <circle cx="20" cy="18" r="6" fill="#fff6e6" />
              </svg>
            </div>
            {pin.neighbours.map((nb, i) => (
              <span key={nb.fdc_id} ref={(el) => (neighEls.current[i] = el)} className="nx-neigh" style={{ opacity: 0 }}>
                {nb.name.length > 34 ? `${nb.name.slice(0, 33)}…` : nb.name}
                <i>{Number(nb.similarity).toFixed(2)}</i>
              </span>
            ))}
          </>
        )}

        {hovered && (
          <div className="nx-map-tip" style={{ left: Math.min(hover.x + 14, dims.current.W - 260), top: hover.y + 16 }} role="status">
            {hovered}
          </div>
        )}

        <div className="nx-map-ctl">
          <button type="button" aria-label="Zoom in" onClick={() => setView({ ...view.current, k: view.current.k * 1.6 }, 250)}>
            +
          </button>
          <button type="button" aria-label="Zoom out" onClick={() => setView({ ...view.current, k: view.current.k / 1.6 }, 250)}>
            −
          </button>
          <button type="button" aria-label="Reset view" onClick={() => { setPin(null); setView({ cx: 500, cy: 500, k: dims.current.fit }, 600); }}>
            ⌂
          </button>
        </div>
        {!engaged && !pin && <p className="nx-map-hint nx-display">click to explore</p>}
      </div>

      <form className="nx-map-drop" onSubmit={dropQuestion}>
        <label htmlFor="map-q" className="sr-only">
          Drop a question on the map
        </label>
        <input id="map-q" value={query} onChange={(e) => setQuery(e.target.value)} maxLength={200} placeholder="Drop your question on the map…" autoComplete="off" />
        <button type="submit" disabled={loc.state === "loading" || !query.trim()}>
          {loc.state === "loading" ? "…" : "Drop it"}
        </button>
        {loc.state === "error" && <span className="nx-map-err">The kitchen is closed. Start the backend to drop pins.</span>}
      </form>
    </section>
  );
}
