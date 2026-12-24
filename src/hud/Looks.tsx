import { useEffect } from "react";
import { store, useAtlas, wear } from "../app/store";
import { mapController } from "../map/HistoricalMap";
import { still } from "../util";

/** Satellite or Atlas, at the top right. */
export default function Looks() {
  const atlas = useAtlas((s) => s.atlas);
  useEffect(() => {
    document.documentElement.dataset.look = atlas ? "atlas" : "satellite";
    // the frame of the window follows, on a phone
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", getComputedStyle(document.body).getPropertyValue("--bg").trim());
  }, [atlas]);
  return (
    <div className="looks card" role="group" aria-label="How the Earth looks">
      <button aria-pressed={!atlas} onClick={() => wear(false)}>Satellite</button>
      <button aria-pressed={atlas} onClick={() => wear(true)}>Atlas</button>
    </div>
  );
}

const closer = (by: number) => { store.set({ opening: false }); mapController.map?.zoomTo(mapController.map.getZoom() + by, { duration: still() ? 0 : 350, essential: true }); };

/** For a mouse without a wheel. A phone has two fingers. */
export function Zoom() {
  return (
    <div className="zoom card">
      <button aria-label="Closer" onClick={() => closer(0.8)}>+</button>
      <button aria-label="Further away" onClick={() => closer(-0.8)}>&minus;</button>
    </div>
  );
}

const TURN: Record<string, [number, number]> = { ArrowLeft: [-140, 0], ArrowRight: [140, 0], ArrowUp: [0, -140], ArrowDown: [0, 140] };
/** The globe from the keyboard: shift and the arrows turn it, plus and minus come closer and go back. */
export function steer(e: KeyboardEvent): boolean {
  const map = mapController.map;
  if (!map || e.metaKey || e.ctrlKey || e.altKey) return false;
  if (e.shiftKey && TURN[e.key]) map.panBy(TURN[e.key], { duration: still() ? 0 : 320 });
  else if (e.key === "+" || e.key === "=") closer(0.5);
  else if (e.key === "-" || e.key === "_") closer(-0.5);
  else return false;
  e.preventDefault();
  return true;
}
