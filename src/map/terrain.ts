import type maplibregl from "maplibre-gl";
import type { ExpressionSpecification } from "maplibre-gl";
import { store } from "../app/store";

/**
 * The real mountains and the detailed rivers come from two free services that
 * are not ours. The globe has mountains painted into it already, and our own
 * simple rivers, so each service only adds to that once it has answered. If
 * one never does, nothing is missing.
 */
const STRENGTH: Record<"satellite" | "atlas", ExpressionSpecification> = {
  // the photograph has light and shadow of its own as far as it goes. Past zoom 7 it blurs, and the terrain carries the detail
  satellite: ["interpolate", ["linear"], ["zoom"], 3, 0, 5, 0.1, 6.5, 0.2, 8, 0.32, 9, 0.34],
  atlas: ["interpolate", ["linear"], ["zoom"], 2.6, 0, 4, 0.3, 6.5, 0.36, 9, 0.34],
};

export function bringInTerrain(map: maplibregl.Map): (atlas: boolean) => void {
  let ground = false, water = false, atlas = false;
  const put = () => { if (ground && map.getLayer("shade")) map.setPaintProperty("shade", "hillshade-exaggeration", STRENGTH[atlas ? "atlas" : "satellite"]); };
  const look = () => {
    if (!map.getLayer("shade")) return;
    if (!ground && map.getZoom() >= 2.5 && has(map, "terrain")) { ground = true; put(); }
    if (!water && map.getZoom() >= 5 && has(map, "rivers")) {
      water = true;
      store.set({ onLoan: true });
      map.setPaintProperty("rivers-near", "line-opacity", ["interpolate", ["linear"], ["zoom"], 5, 0, 5.6, 0.72]);
      map.setPaintProperty("rivers-far", "line-opacity", ["interpolate", ["linear"], ["zoom"], 2.4, 0, 3.4, 0.55, 5, 0.55, 5.6, 0]);
    }
    if (ground && water) map.off("sourcedata", look);
  };
  map.on("sourcedata", look);
  return (a) => { atlas = a; put(); };
}

/** Whether everything asked of a service for this view has come, with at least one piece really there. */
function has(map: maplibregl.Map, id: string): boolean {
  const came = map.style.tileManagers[id];
  return !!came && map.isSourceLoaded(id) && came.getRenderableIds().some((k) => came.getTileByID(k)?.hasData());
}
