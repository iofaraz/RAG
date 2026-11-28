"use client";

import { useEffect, useState } from "react";
import { useInView } from "./data";

/** Mounts its children (a heavy scene) only once the visitor scrolls near it. */
export default function Lazy({ children, minHeight = "100svh", background }) {
  const [ref, inView] = useInView("900px", true);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (inView) setShown(true);
  }, [inView]);
  return (
    <div ref={ref} style={{ minHeight, background }}>
      {shown ? children : null}
    </div>
  );
}
