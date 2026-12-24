import { useEffect, useState } from "react";
import { useAtlas } from "../app/store";

/** Names the open maps under this one when they first appear, and then leaves. The full list is always in About and sources. */
export default function Credit() {
  const on = useAtlas((s) => s.onLoan), [gone, setGone] = useState(false);
  useEffect(() => {
    if (!on) return;
    const t = window.setTimeout(() => setGone(true), 8000);
    return () => clearTimeout(t);
  }, [on]);
  if (!on) return null;
  return (
    <p className={`credit ${gone ? "is-gone" : ""}`} aria-hidden={gone}>
      Rivers &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>, <a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a>, &copy; <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">OpenMapTiles</a>. Heights &copy; <a href="https://mapterhorn.com/attribution/" target="_blank" rel="noopener noreferrer">Mapterhorn</a>
    </p>
  );
}
