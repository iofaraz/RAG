"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import AskLive from "./AskLive";
import FourthWall, { SoundToggle } from "./FourthWall";
import Grounding from "./Grounding";
import Logo from "../brand/Logo";
import Hero from "./Hero";
import Lazy from "./Lazy";
import Outro from "./Outro";
import "./site.css";
import "./ask.css";
import "./graph.css";
import "./map.css";
import "./game.css";
import "./outro.css";
import "./wall.css";

const GraphScene = dynamic(() => import("./GraphScene"), { ssr: false });
const MapScene = dynamic(() => import("./MapScene"), { ssr: false });

export default function Site() {
  const siteRef = useRef(null);
  const [tone, setTone] = useState("dark");

  // the top bar follows the scene underneath it; big type skews a little with scroll speed
  useEffect(() => {
    let frame = 0;
    let lastY = window.scrollY;
    let v = 0;
    const update = () => {
      frame = 0;
      const y = window.scrollY;
      v += (y - lastY - v) * 0.25;
      lastY = y;
      siteRef.current?.style.setProperty("--skew", `${Math.max(-5, Math.min(5, v * -0.08)).toFixed(2)}deg`);
      const scenes = document.querySelectorAll("[data-scene]");
      let next = "dark";
      for (const s of scenes) {
        const r = s.getBoundingClientRect();
        if (r.top <= 40 && r.bottom > 40) {
          const t = s.dataset.tone;
          next = t === "cream" || t === "saffron" || t === "tomato" ? "light" : "dark";
        }
      }
      setTone((cur) => (cur === next ? cur : next));
      if (Math.abs(v) > 0.05) frame = requestAnimationFrame(update);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div className="nx-site" ref={siteRef}>
      <header className="nx-nav" data-tone={tone}>
        <Link href="/" className="nx-logo" aria-label="NutriX home">
          <Logo />
          NutriX
        </Link>
        <nav className="nx-nav-actions" aria-label="Site">
          <SoundToggle />
          <Link href="/chat" className="nx-pill">
            Open chat →
          </Link>
        </nav>
      </header>
      <main id="main-content">
        <Hero />
        <AskLive />
        <Lazy minHeight="max(100svh, 760px)" background="var(--saffron)">
          <GraphScene />
        </Lazy>
        <Lazy minHeight="max(100svh, 700px)" background="var(--espresso)">
          <MapScene />
        </Lazy>
        <Grounding />
        <Outro />
      </main>
      <FourthWall />
    </div>
  );
}
