import maplibregl, { type CircleLayerSpecification, type ExpressionSpecification, type FilterSpecification, type LineLayerSpecification, type Map as GLMap, type PointLike, type StyleSpecification } from "maplibre-gl";
import { Protocol } from "pmtiles";
import { asset } from "../util";
import { LAND } from "./palette";

// The coastline is one file; this lets the map ask for just the pieces it shows.
maplibregl.addProtocol("pmtiles", new Protocol().tile);

/** Filter sentinel meaning "match nothing" for the hover/selection layers. */
export const NO_MATCH = "__none__";

/** The sea at the shore. The pictures of the sea floor (scripts/app/ground.py) fade into this same colour. */
const SEA = "#143440";
const RIVER = "#74a9bd", NIGHT = "#080a0c", LIGHT = "#fff0d2";

/**
 * The state under a point, or nothing if the point is at sea.
 *
 * States are drawn a little way out under the water, and the real 1:10m sea is
 * painted over them. That is also what makes their colour stop at the true
 * coast. So the water has to be asked first.
 */
export function stateUnder(map: GLMap, point: PointLike) {
  const hit = map.queryRenderedFeatures(point, { layers: ["sea", "polity-fill"] })[0];
  return hit && hit.layer.id === "polity-fill" ? hit : null;
}

const EMPTY = { type: "FeatureCollection" as const, features: [] };
/** Without this every bend in a border is a hard corner. */
const ROUND = { "line-join": "round", "line-cap": "round" } as const;
type Num = ExpressionSpecification;

/** Dated sites are the last thing to come in as you get closer. */
export const SITE_ZOOM = 5.4;

/** A blurred location is a wide faint patch, not a point: the source hid where it really is. */
function sitePaint(): CircleLayerSpecification["paint"] {
  const spot = (wide: number, small: number) => ["case", ["==", ["get", "blurred"], 1], wide, small] as ExpressionSpecification;
  return {
    "circle-color": "#ecd9a0",
    "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, spot(10, 1.6), 9, spot(34, 4)],
    "circle-blur": spot(1, 0.15),
    "circle-opacity": ["interpolate", ["linear"], ["zoom"], SITE_ZOOM, 0, SITE_ZOOM + 0.9, spot(0.3, 0.8)],
  };
}

const BROAD: FilterSpecification = ["==", ["get", "K"], "broad"];
const NAMED: FilterSpecification = ["!=", ["get", "K"], "broad"];

/** The outline of a homeland is only roughly known, so it fades into the land. */
const softEdge: LineLayerSpecification["paint"] = {
  "line-color": LAND,
  "line-width": ["interpolate", ["exponential", 2], ["zoom"], 1, 1.4, 3, 4, 9, 300],
  // half the width: solid on the outline itself, gone by the edge of the band
  "line-blur": ["interpolate", ["exponential", 2], ["zoom"], 1, 0.7, 3, 2, 9, 150],
  // homelands that overlap would otherwise be cut up by each other's edges
  "line-opacity": ["case", ["has", "U"], 0.45, 0.9],
};

/** Ground kilometres as pixels: doubles with every step of zoom. `half` gives half of it, for the blur that melts a line away to both sides. */
const wide = (least: number, at9: number, half = 1): Num => ["interpolate", ["exponential", 2], ["zoom"], 3, least * half, 9, at9 * half];

/** Which style layers each switch turns on and off. */
export const LAYER_IDS = {
  political: ["polity-fill", "melt-soft", "melt-traced", "glow-soft", "glow-traced", "glow-sharp", "border-sharp"],
  peoples: ["people-broad", "people-broad-edge", "people-mask", "people-fill", "people-edge", "people-hover", "people-selected"],
  sites: ["sites"],
} as const;

const only = (id: string, key: string, name: string): [string, FilterSpecification] => [id, ["==", ["get", key], name]];

/** Lights up what is chosen by quietly darkening the rest. */
export function showChosen(map: GLMap, chosen: { group?: string; people?: string }): void {
  if (!map.getLayer("polity-chosen")) return;
  const on = !!(chosen.group || chosen.people);
  for (const [id, f] of [only("polity-chosen", "__group", chosen.group ?? NO_MATCH), only("people-selected", "N", chosen.people ?? NO_MATCH)]) map.setFilter(id, f);
  if (chosen.group || !on) map.setFilter("polity-dim", ["!=", ["get", "__group"], chosen.group ?? NO_MATCH]);
  if (chosen.people || !on) map.setFilter("people-dim", ["all", NAMED, ["!=", ["get", "N"], chosen.people ?? NO_MATCH]] as FilterSpecification);
  for (const id of ["polity-dim", "people-dim"]) map.setPaintProperty(id, "fill-opacity", on ? 0.34 : 0);
}

const SLOW = { duration: 1200, delay: 0 };
const edge = (d: 0 | 1 | 2, key: "mid" | "glow"): FilterSpecification => ["all", ["has", key], ["==", ["get", "D"], d]] as FilterSpecification;

/**
 * From the bottom up: bare land, peoples, states as flat tints, the places where
 * rough borders melt into each other, then the terrain over all of it as light,
 * shadow and pale high ground, then glow, rivers, and the sea on top.
 *
 * The terrain layers start at nothing. terrain.ts brings them in.
 */
export function baseStyle(): StyleSpecification {
  const own = (name: string) => new URL(asset(`ground/${name}/`), window.location.href).href + "{z}/{x}-{y}.webp";
  return {
    version: 8,
    projection: { type: "globe" },
    sky: { "atmosphere-blend": 0 },
    transition: SLOW,
    sources: {
      borders: { type: "geojson", data: EMPTY },
      lines: { type: "geojson", data: EMPTY },
      peoples: { type: "geojson", data: EMPTY, tolerance: 0.1 },
      sites: { type: "geojson", data: EMPTY },
      water: { type: "geojson", data: asset("ground/water.json") },
      coast: { type: "vector", url: `pmtiles://${new URL(asset("data/coast.pmtiles"), window.location.href).href}` },
      seafloor: { type: "raster", tiles: [own("sea")], tileSize: 512, maxzoom: 5 },
      hills: { type: "raster", tiles: [own("hills")], tileSize: 512, maxzoom: 3 },
      terrain: { type: "raster-dem", tiles: ["https://tiles.mapterhorn.com/{z}/{x}/{y}.webp"], encoding: "terrarium", tileSize: 512, maxzoom: 12 },
      rivers: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
    },
    layers: [
      { id: "land", type: "background", paint: { "background-color": LAND } },
      // Two steps up from bare land: wide labels, then named peoples. Each hides
      // the one before it, so the most exact thing known about a place is what
      // shows. Edges fade out over tens of kilometres, because the source only
      // knows roughly where a homeland ran, and many of them overlapped.
      { id: "people-broad", type: "fill", source: "peoples", filter: BROAD, paint: { "fill-color": "#403c2d", "fill-antialias": false } },
      { id: "people-broad-edge", type: "line", layout: ROUND, source: "peoples", filter: BROAD, paint: softEdge },
      { id: "people-mask", type: "fill", source: "peoples", filter: NAMED, paint: { "fill-color": LAND, "fill-antialias": false } },
      { id: "people-fill", type: "fill", source: "peoples", filter: NAMED, paint: { "fill-color": ["get", "__color"], "fill-opacity": 0.2, "fill-antialias": false } },
      { id: "people-edge", type: "line", layout: ROUND, source: "peoples", filter: NAMED, paint: softEdge },
      // under the states, or it would darken a state wherever a people lives inside it
      { id: "people-dim", type: "fill", source: "peoples", filter: NAMED, paint: { "fill-color": NIGHT, "fill-opacity": 0, "fill-antialias": false } },
      { id: "polity-fill", type: "fill", source: "borders", paint: { "fill-color": ["get", "__tint"], "fill-antialias": false } },
      // A rough border is known to within 25 km or so. The two colours melt into each other over that
      // distance on the ground, so it gets wider as you come closer and never turns into a line.
      { id: "melt-traced", type: "line", layout: ROUND, source: "lines", filter: edge(2, "mid"), paint: { "line-color": ["get", "mid"], "line-width": wide(1.6, 50), "line-blur": wide(1.6, 50, 0.5) } },
      { id: "melt-soft", type: "line", layout: ROUND, source: "lines", filter: edge(0, "mid"), paint: { "line-color": ["get", "mid"], "line-width": wide(6, 340), "line-blur": wide(6, 340, 0.5) } },
      { id: "people-hover", type: "fill", source: "peoples", filter: ["==", ["get", "N"], NO_MATCH], paint: { "fill-color": LIGHT, "fill-opacity": 0.07, "fill-antialias": false } },
      { id: "polity-hover", type: "fill", source: "borders", filter: ["==", ["get", "__group"], NO_MATCH], paint: { "fill-color": LIGHT, "fill-opacity": 0.07, "fill-antialias": false } },
      { id: "polity-dim", type: "fill", source: "borders", paint: { "fill-color": NIGHT, "fill-opacity": 0, "fill-antialias": false } },

      { id: "hills", type: "raster", source: "hills", paint: { "raster-opacity": 0.85, "raster-fade-duration": 600 } },
      {
        id: "height", type: "color-relief", source: "terrain",
        paint: {
          "color-relief-opacity": 0,
          "color-relief-color": ["interpolate", ["linear"], ["elevation"],
            0, "rgba(128,118,92,0)", 300, "rgba(128,118,92,0.04)", 1000, "rgba(138,127,103,0.16)", 2200, "rgba(150,141,120,0.34)",
            3500, "rgba(164,158,143,0.48)", 5000, "rgba(188,185,176,0.6)", 6500, "rgba(222,222,218,0.76)"],
        },
      },
      {
        id: "shade", type: "hillshade", source: "terrain",
        paint: {
          "hillshade-exaggeration": 0,
          "hillshade-shadow-color": "#0b0c0a",
          "hillshade-highlight-color": "rgba(255,240,214,0.55)",
          "hillshade-accent-color": "#15150f",
          "hillshade-illumination-direction": 315,
        },
      },

      { id: "glow-soft", type: "line", layout: ROUND, source: "lines", filter: edge(0, "glow"), paint: { "line-color": ["get", "glow"], "line-opacity": ["interpolate", ["linear"], ["zoom"], 3.5, 0.4, 5.5, 0.18, 7.5, 0.04], "line-offset": wide(2.4, 62), "line-width": wide(5, 124), "line-blur": wide(5, 124, 0.5) } },
      { id: "glow-traced", type: "line", layout: ROUND, source: "lines", filter: edge(2, "glow"), paint: { "line-color": ["get", "glow"], "line-opacity": ["interpolate", ["linear"], ["zoom"], 3.5, 0.42, 6, 0.26, 8, 0.1], "line-offset": wide(2.2, 22), "line-width": wide(4.4, 44), "line-blur": wide(4.4, 44, 0.5) } },
      { id: "glow-sharp", type: "line", layout: ROUND, source: "lines", filter: edge(1, "glow"), paint: { "line-color": ["get", "glow"], "line-opacity": 0.5, "line-offset": ["interpolate", ["linear"], ["zoom"], 2, 1.8, 6, 4, 9, 6], "line-width": ["interpolate", ["linear"], ["zoom"], 2, 3.6, 6, 8, 9, 12], "line-blur": ["interpolate", ["linear"], ["zoom"], 2, 1.8, 6, 4, 9, 6] } },
      { id: "border-sharp", type: "line", layout: ROUND, source: "lines", filter: edge(1, "mid"), paint: { "line-color": "#14120d", "line-opacity": ["case", ["has", "inner"], 0.28, 0.7], "line-width": ["interpolate", ["linear"], ["zoom"], 1, 0.5, 5, 1.1, 9, 1.8] } },
      { id: "polity-chosen", type: "line", layout: ROUND, source: "lines", filter: ["==", ["get", "__group"], NO_MATCH], paint: { "line-color": LIGHT, "line-opacity": ["interpolate", ["linear"], ["zoom"], 2, 0.3, 5, 0.42], "line-offset": ["interpolate", ["linear"], ["zoom"], 2, 0.4, 6, 4], "line-width": ["interpolate", ["linear"], ["zoom"], 1, 1.4, 6, 9], "line-blur": ["interpolate", ["linear"], ["zoom"], 1, 0.7, 6, 5] } },
      { id: "people-selected", type: "line", layout: ROUND, source: "peoples", filter: ["==", ["get", "N"], NO_MATCH], paint: { "line-color": LIGHT, "line-opacity": 0.5, "line-width": ["interpolate", ["linear"], ["zoom"], 1, 3, 6, 14], "line-blur": ["interpolate", ["linear"], ["zoom"], 1, 1.5, 6, 7] } },

      { id: "rivers-far", type: "line", source: "water", layout: ROUND, filter: ["has", "r"], paint: { "line-color": RIVER, "line-opacity": 0.55, "line-width": ["interpolate", ["linear"], ["zoom"], 1.5, ["interpolate", ["linear"], ["get", "r"], 1, 0.7, 4, 0.2, 6, 0], 5, ["interpolate", ["linear"], ["get", "r"], 1, 1.7, 9, 0.6]] } },
      // The "river" class only: canals, ditches and everything else people dug are left out, and so are rivers in pipes.
      { id: "rivers-near", type: "line", source: "rivers", "source-layer": "waterway", minzoom: 5, layout: ROUND, filter: ["all", ["==", ["get", "class"], "river"], ["!=", ["get", "brunnel"], "tunnel"]], paint: { "line-color": RIVER, "line-opacity": 0, "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.9, 7, 1.3, 9, 2] } },
      { id: "lakes", type: "fill", source: "water", filter: ["!", ["has", "r"]], paint: { "fill-color": "#1d4552" } },

      { id: "sea", type: "fill", source: "coast", "source-layer": "sea", paint: { "fill-color": SEA, "fill-antialias": true } },
      { id: "seafloor", type: "raster", source: "seafloor", paint: { "raster-opacity": ["interpolate", ["linear"], ["zoom"], 5.5, 1, 7.5, 0.22, 9, 0], "raster-fade-duration": 600 } },
      { id: "shore", type: "line", layout: ROUND, source: "coast", "source-layer": "shore", paint: { "line-color": "#8fb4bb", "line-opacity": ["interpolate", ["linear"], ["zoom"], 1, 0.1, 6, 0.28], "line-width": ["interpolate", ["linear"], ["zoom"], 1, 0.5, 6, 1] } },
      { id: "sites", type: "circle", source: "sites", minzoom: SITE_ZOOM, paint: sitePaint() },
    ],
  };
}
