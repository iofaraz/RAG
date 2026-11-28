"use client";

import { useEffect, useRef, useState } from "react";

// ---- real data loaders (files exported from the real USDA/Neo4j data; see graph/export_site_graph.py) ----

let graphPromise;
export function loadGraph() {
  graphPromise ??= fetch("/data/knowledge-graph.json")
    .then((r) => {
      if (!r.ok) throw new Error("knowledge graph unavailable");
      return r.json();
    })
    .then((raw) => {
      const foods = raw.nodes.filter((n) => n.type === "food");
      const nutrients = raw.nodes.filter((n) => n.type === "nutrient");
      const goals = raw.nodes.filter((n) => n.type === "goal");
      const byId = new Map(raw.nodes.map((n) => [n.id, n]));
      const nutrientKey = (id) => id.replace("nutrient:", "");
      return { foods, nutrients, goals, links: raw.links, byId, nutrientKey, source: raw.source };
    })
    .catch((error) => {
      graphPromise = undefined;
      throw error;
    });
  return graphPromise;
}

let mapPromise;
export function loadMap() {
  mapPromise ??= fetch("/data/embedding-map.json")
    .then((r) => {
      if (!r.ok) throw new Error("embedding map unavailable");
      return r.json();
    })
    .catch((error) => {
      mapPromise = undefined;
      throw error;
    });
  return mapPromise;
}

export function useGraph() {
  const [graph, setGraph] = useState(null);
  useEffect(() => {
    let live = true;
    loadGraph().then((g) => live && setGraph(g)).catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return graph;
}

// ---- small hooks ----

export function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(q.matches);
    update();
    q.addEventListener("change", update);
    return () => q.removeEventListener("change", update);
  }, []);
  return reduced;
}

/** True while the element is (near) the viewport. Used to pause rAF loops off-screen. */
export function useInView(margin = "0px", once = false) {
  const ref = useRef(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return undefined;
    const io = new IntersectionObserver(
      ([entry]) => {
        setInView(entry.isIntersecting);
        if (once && entry.isIntersecting) io.disconnect();
      },
      { rootMargin: margin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [margin, once]);
  return [ref, inView];
}

/** Counts 0 -> target (eased) once `start` becomes true. */
export function useCountUp(target, start, duration = 1800) {
  const reduced = useReducedMotion();
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (!start) return undefined;
    if (reduced) {
      setValue(target);
      return undefined;
    }
    let frame;
    const began = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - began) / duration);
      setValue(Math.round(target * (1 - Math.pow(1 - t, 4))));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, start, duration, reduced]);
  return value;
}

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;

export function fmt(value, digits = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "–";
  return Number(n.toFixed(n >= 100 ? 0 : digits)).toString();
}

// ---- sound: muted by default, tiny synthesized pops (no audio files) ----

let audioCtx;
let soundOn = false;
export function setSound(on) {
  soundOn = on;
}
export function isSoundOn() {
  return soundOn;
}
export function pop(freq = 520, dur = 0.09, type = "sine", gain = 0.07) {
  if (!soundOn || typeof window === "undefined") return;
  try {
    audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.6, t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + dur);
  } catch {
    /* audio is optional */
  }
}
