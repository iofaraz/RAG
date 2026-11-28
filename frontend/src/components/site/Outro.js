"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { pop, useCountUp, useInView, useReducedMotion } from "./data";

const NUMBERS = [
  { n: 13694, label: "foods" },
  { n: 310953, label: "food → nutrient links" },
  { n: 384, label: "dimensions per food" },
];

const TEAM = [
  { name: "Muhammad Ali", id: "553575", bg: "var(--citrus)", fg: "var(--espresso)", rot: -5 },
  { name: "Muhammad Haroon Ahmed", id: "553116", bg: "var(--cream)", fg: "var(--espresso)", rot: 3 },
  { name: "Sajeel Nadeem", id: "540994", bg: "var(--beet)", fg: "var(--cream)", rot: -2 },
  { name: "Faraz Rasheed", id: "572957", bg: "var(--plum)", fg: "var(--cream)", rot: 5 },
];
const STACK = ["Next.js", "FastAPI", "ChromaDB", "Neo4j", "MiniLM", "Groq gpt-oss-120b", "USDA FoodData Central"];

function Counter({ n, label, start }) {
  const v = useCountUp(n, start, 2200);
  return (
    <div className="nx-big">
      <b className="nx-display">{v.toLocaleString("en-US")}</b>
      <span>{label}</span>
    </div>
  );
}

/** A sticker you can pick up and move. */
function Draggable({ children, rot, style, className }) {
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const drag = useRef(null);
  return (
    <div
      className={className}
      style={{ ...style, transform: `translate(${pos.x}px, ${pos.y}px) rotate(${drag.current ? 0 : rot}deg)` }}
      onPointerDown={(e) => {
        drag.current = { sx: e.clientX - pos.x, sy: e.clientY - pos.y };
        e.currentTarget.setPointerCapture(e.pointerId);
        pop(500, 0.06, "square", 0.03);
      }}
      onPointerMove={(e) => {
        if (drag.current) setPos({ x: e.clientX - drag.current.sx, y: e.clientY - drag.current.sy });
      }}
      onPointerUp={() => {
        drag.current = null;
        setPos((p) => ({ ...p }));
      }}
    >
      {children}
    </div>
  );
}

export default function Outro() {
  const router = useRouter();
  const reduced = useReducedMotion();
  const [ref, inView] = useInView("-10% 0px");
  const [wipe, setWipe] = useState(null);

  function open(e) {
    e.preventDefault();
    pop(600, 0.2, "triangle", 0.08);
    if (reduced) {
      router.push("/chat");
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    setWipe({ x: e.clientX || r.left + r.width / 2, y: e.clientY || r.top + r.height / 2 });
  }

  return (
    <section ref={ref} id="outro" className="nx-scene nx-outro" data-tone="tomato" data-scene aria-label="Open NutriX">
      <i className="nx-blob" style={{ left: "85%", top: "10%", width: "46vmax", height: "46vmax", background: "radial-gradient(circle, #ffb21f 0%, rgba(255,178,31,0) 62%)", opacity: 0.8 }} />
      <i className="nx-blob" style={{ left: "5%", top: "95%", width: "40vmax", height: "40vmax", background: "radial-gradient(circle, #d6246e 0%, rgba(214,36,110,0) 62%)", opacity: 0.55 }} />

      <div className="nx-bigs">
        {NUMBERS.map((x) => (
          <Counter key={x.label} n={x.n} label={x.label} start={inView} />
        ))}
      </div>

      <div className="nx-team" aria-label="Team">
        {TEAM.map((t) => (
          <Draggable key={t.id} rot={t.rot} className="nx-team-sticker" style={{ background: t.bg, color: t.fg }}>
            <b>{t.name}</b>
            <span>{t.id}</span>
          </Draggable>
        ))}
        <Draggable rot={-3} className="nx-team-sticker partner" style={{ background: "var(--espresso)", color: "var(--cream)" }}>
          <b>Victreat Health Tech</b>
          <span>NSTP partner</span>
        </Draggable>
      </div>

      <ul className="nx-stack" aria-label="Built with">
        {STACK.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>

      <a href="/chat" className="nx-open nx-display" onClick={open}>
        Open NutriX <span aria-hidden="true">→</span>
      </a>
      <p className="nx-foot">NUST · Software Engineering project</p>

      {wipe && (
        <div
          className="nx-wipe"
          style={{ left: wipe.x, top: wipe.y }}
          onAnimationEnd={() => router.push("/chat")}
          aria-hidden="true"
        />
      )}
    </section>
  );
}
