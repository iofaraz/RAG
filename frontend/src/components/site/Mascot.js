"use client";

import { useEffect, useRef } from "react";

/** Tomato mascot. Its pupils follow the visitor's cursor (or finger). `mood`: "smile" | "yum" | "oh". */
export default function Mascot({ size = 96, mood = "smile", className, style }) {
  const svgRef = useRef(null);
  const leftRef = useRef(null);
  const rightRef = useRef(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    let frame = 0;
    let px = 0;
    let py = 0;
    const apply = () => {
      frame = 0;
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const dx = px - (rect.left + rect.width / 2);
      const dy = py - (rect.top + rect.height * 0.46);
      const dist = Math.hypot(dx, dy) || 1;
      const reach = Math.min(1, dist / 220) * 5.2;
      const t = `translate(${(dx / dist) * reach}px, ${(dy / dist) * reach}px)`;
      if (leftRef.current) leftRef.current.style.transform = t;
      if (rightRef.current) rightRef.current.style.transform = t;
    };
    const onMove = (e) => {
      px = e.clientX;
      py = e.clientY;
      if (!frame) frame = requestAnimationFrame(apply);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  const mouth =
    mood === "yum"
      ? "M36 68C42 82 58 82 64 68C58 72 42 72 36 68Z"
      : mood === "oh"
        ? "M44 70C44 64 56 64 56 70C56 78 44 78 44 70Z"
        : "M38 68C44 76 56 76 62 68";

  return (
    <svg ref={svgRef} viewBox="0 0 100 100" width={size} height={size} className={className} style={style} aria-hidden="true" focusable="false">
      <ellipse cx="50" cy="94" rx="30" ry="4" fill="#000" opacity="0.18" />
      <path d="M50 18C50 10 54 6 60 4" stroke="#3d7a1a" strokeWidth="4" strokeLinecap="round" fill="none" />
      <path d="M50 22C38 14 26 20 24 28C34 32 44 30 50 22Z" fill="#3ccf6e" />
      <path d="M50 22C62 12 76 18 78 28C66 32 56 30 50 22Z" fill="#2fa84f" />
      <circle cx="50" cy="58" r="38" fill="#ff4a2b" stroke="#fff6e6" strokeWidth="5" />
      <ellipse cx="30" cy="40" rx="6" ry="9" fill="#fff" opacity="0.3" transform="rotate(28 30 40)" />
      <circle cx="37" cy="52" r="10.5" fill="#fff6e6" />
      <circle cx="63" cy="52" r="10.5" fill="#fff6e6" />
      <g ref={leftRef} style={{ transition: "transform 80ms linear" }}>
        <circle cx="37" cy="52" r="5" fill="#1a0805" />
        <circle cx="35.5" cy="50" r="1.5" fill="#fff" />
      </g>
      <g ref={rightRef} style={{ transition: "transform 80ms linear" }}>
        <circle cx="63" cy="52" r="5" fill="#1a0805" />
        <circle cx="61.5" cy="50" r="1.5" fill="#fff" />
      </g>
      <path d={mouth} stroke="#1a0805" strokeWidth="3.4" strokeLinecap="round" fill={mood === "smile" ? "none" : "#1a0805"} />
      <circle cx="24" cy="66" r="5" fill="#ffb21f" opacity="0.55" />
      <circle cx="76" cy="66" r="5" fill="#ffb21f" opacity="0.55" />
    </svg>
  );
}
