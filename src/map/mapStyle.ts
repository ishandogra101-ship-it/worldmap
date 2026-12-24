import type { CircleLayerSpecification, ExpressionSpecification, Map as GLMap, StyleSpecification } from "maplibre-gl";
import { asset } from "../util";

const EMPTY = { type: "FeatureCollection" as const, features: [] };
/** Without this every bend of a river is a hard corner. */
const ROUND = { "line-join": "round", "line-cap": "round" } as const;

/** Dated sites are the last thing to come in as you get closer. */
export const SITE_ZOOM = 5.4;

/** A blurred location is a wide faint patch, not a point: the source hid where it really is. */
function sitePaint(): CircleLayerSpecification["paint"] {
  const spot = (wide: number, small: number) => ["case", ["==", ["get", "blurred"], 1], wide, small] as ExpressionSpecification;
  return {
    "circle-color": "#f1e2b4",
    "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, spot(10, 1.6), 9, spot(34, 4)],
    "circle-blur": spot(1, 0.15),
    "circle-opacity": ["interpolate", ["linear"], ["zoom"], SITE_ZOOM, 0, SITE_ZOOM + 0.9, spot(0.3, 0.8)],
  };
}

/** What changes with the look: the light on the mountains and the colour of the rivers. */
const WEAR = {
  satellite: { river: "#7fa9c4", shadow: "#05080b", light: "rgba(255,246,228,.5)", accent: "#0c1116", site: "#f1e2b4" },
  atlas: { river: "#7ba6c8", shadow: "#5b6672", light: "rgba(255,255,255,.85)", accent: "#8b949d", site: "#8a5a1c" },
};

/**
 * The map itself is painted by globe/layer.ts, which is put in at the bottom.
 * What the style holds lies over it: the light and shadow of the real
 * mountains, the rivers, and the dated sites. The terrain layer starts at
 * nothing. terrain.ts brings it in.
 */
export function baseStyle(): StyleSpecification {
  const c = WEAR.satellite;
  return {
    version: 8,
    projection: { type: "globe" },
    sky: { "atmosphere-blend": 0 },
    transition: { duration: 700, delay: 0 },
    sources: {
      sites: { type: "geojson", data: EMPTY },
      water: { type: "geojson", data: asset("ground/water.json") },
      terrain: { type: "raster-dem", tiles: ["https://tiles.mapterhorn.com/{z}/{x}/{y}.webp"], encoding: "terrarium", tileSize: 512, maxzoom: 12 },
      rivers: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
    },
    layers: [
      { id: "shade", type: "hillshade", source: "terrain", minzoom: 2.5, paint: { "hillshade-exaggeration": 0, "hillshade-shadow-color": c.shadow, "hillshade-highlight-color": c.light, "hillshade-accent-color": c.accent, "hillshade-illumination-direction": 315 } },
      { id: "rivers-far", type: "line", source: "water", layout: ROUND, minzoom: 2.4, paint: { "line-color": c.river, "line-opacity": ["interpolate", ["linear"], ["zoom"], 2.4, 0, 3.4, 0.55], "line-width": ["interpolate", ["linear"], ["zoom"], 2.4, ["interpolate", ["linear"], ["get", "r"], 1, 0.8, 4, 0.3, 6, 0], 5, ["interpolate", ["linear"], ["get", "r"], 1, 1.7, 9, 0.6]] } },
      // The "river" class only: canals, ditches and everything else people dug are left out, and so are rivers in pipes.
      { id: "rivers-near", type: "line", source: "rivers", "source-layer": "waterway", minzoom: 5, layout: ROUND, filter: ["all", ["==", ["get", "class"], "river"], ["!=", ["get", "brunnel"], "tunnel"]], paint: { "line-color": c.river, "line-opacity": 0, "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.9, 7, 1.3, 9, 2] } },
      { id: "sites", type: "circle", source: "sites", minzoom: SITE_ZOOM, paint: sitePaint() },
    ],
  };
}

/** Changes the layers that lie over the globe to go with its look. */
export function dress(map: GLMap, atlas: boolean): void {
  if (!map.getLayer("shade")) return;
  const c = atlas ? WEAR.atlas : WEAR.satellite;
  map.setPaintProperty("shade", "hillshade-shadow-color", c.shadow);
  map.setPaintProperty("shade", "hillshade-highlight-color", c.light);
  map.setPaintProperty("shade", "hillshade-accent-color", c.accent);
  for (const id of ["rivers-far", "rivers-near"]) map.setPaintProperty(id, "line-color", c.river);
  map.setPaintProperty("sites", "circle-color", c.site);
}
