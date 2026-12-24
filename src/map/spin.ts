import type maplibregl from "maplibre-gl";
import { still } from "../util";

/** Degrees a second: once round in five minutes. */
const SPEED = 1.2;
const PIECE = 60;

/**
 * Turns the globe slowly, from west to east like the real one, until it is told to stop.
 *
 * It is one long, even move at a time and not a jump in every frame, so nothing
 * that waits for the map to come to rest is woken sixty times a second.
 */
export function spin(map: maplibregl.Map): () => void {
  if (still()) return () => {};
  let on = true, first = true, busy = false;
  const turn = () => {
    // starting a piece ends the one before, and that says "moveend" again
    if (!on || busy) return;
    busy = true;
    const c = map.getCenter(), begin = first;
    first = false;
    // the first piece starts from rest
    map.easeTo({ center: [c.lng - PIECE, c.lat], duration: (PIECE / SPEED) * 1000, easing: begin ? (t) => (t < 0.08 ? (t * t) / 0.16 : t - 0.04) / 0.96 : (t) => t, essential: true });
    busy = false;
  };
  map.on("moveend", turn);
  turn();
  return () => {
    if (!on) return;
    on = false;
    map.off("moveend", turn);
    // let go of gently, unless a hand is already on it
    if (map.isEasing()) map.easeTo({ center: [map.getCenter().lng - SPEED * 0.45, map.getCenter().lat], duration: 900, easing: (t) => 1 - (1 - t) ** 2, essential: true });
  };
}
