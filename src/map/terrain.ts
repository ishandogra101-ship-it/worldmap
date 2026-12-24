import type maplibregl from "maplibre-gl";
import type { ExpressionSpecification } from "maplibre-gl";
import { store } from "../app/store";

/**
 * The real terrain and the detailed rivers come from two free services that
 * are not ours. So the map starts with our own light pictures of the hills and
 * our own simple rivers, and each service takes over only once it has answered.
 * If one never does, nothing is missing: the light version simply stays.
 */
const STRENGTH: ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], 1, 0.62, 4, 0.5, 6.5, 0.42, 9, 0.36];

export function bringInTerrain(map: maplibregl.Map): void {
  let ground = false, water = false;
  const look = () => {
    if (!map.getLayer("shade")) return;
    if (!ground && has(map, "terrain")) {
      ground = true;
      map.setPaintProperty("shade", "hillshade-exaggeration", STRENGTH);
      map.setPaintProperty("height", "color-relief-opacity", 1);
      map.setPaintProperty("hills", "raster-opacity", 0);
    }
    if (!water && map.getZoom() >= 5 && has(map, "rivers")) {
      water = true;
      store.set({ onLoan: true });
      map.setPaintProperty("rivers-near", "line-opacity", ["interpolate", ["linear"], ["zoom"], 5, 0, 5.6, 0.72]);
      map.setPaintProperty("rivers-far", "line-opacity", ["interpolate", ["linear"], ["zoom"], 5, 0.55, 5.6, 0]);
    }
    if (ground && water) map.off("sourcedata", look);
  };
  map.on("sourcedata", look);
}

/** Whether everything asked of a service for this view has come, with at least one piece really there. */
function has(map: maplibregl.Map, id: string): boolean {
  const came = map.style.tileManagers[id];
  return !!came && map.isSourceLoaded(id) && came.getRenderableIds().some((k) => came.getTileByID(k)?.hasData());
}
