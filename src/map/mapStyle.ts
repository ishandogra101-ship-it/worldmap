import { TRY } from "../sky/try";
import maplibregl, { type CircleLayerSpecification, type ExpressionSpecification, type FilterSpecification, type LineLayerSpecification, type Map as GLMap, type PointLike, type StyleSpecification } from "maplibre-gl";
import { Protocol } from "pmtiles";
import { ageOf } from "../look/ages";
import { asset } from "../util";

// The coastline is one file; this lets the map ask for just the pieces it shows.
maplibregl.addProtocol("pmtiles", new Protocol().tile);

/** Filter sentinel meaning "match nothing" for the hover/selection layers. */
export const NO_MATCH = "__none__";

const LAND = "#9f5c2e", EDGE = "#3a1408", RIVER = "#1a3fae", GOLD = "#ffd84a", NIGHT = "#1b0a26";

/**
 * The state under a point, or nothing if the point is at sea.
 *
 * States are drawn a little way out under the water, and the real 1:10m sea is
 * painted over them. So the water has to be asked first.
 */
export function stateUnder(map: GLMap, point: PointLike) {
  const hit = map.queryRenderedFeatures(point, { layers: ["sea", "polity-fill"] })[0];
  return hit && hit.layer.id === "polity-fill" ? hit : null;
}

const EMPTY = { type: "FeatureCollection" as const, features: [] };
/** Without this every bend in a border is a hard corner. */
const ROUND = { "line-join": "round", "line-cap": "round" } as const;

/** From here in, dated sites are drawn over states and peoples too. */
const SITE_ZOOM = 5;

/** A blurred location is a wide faint patch, not a point: the source hid where it really is. */
function sitePaint(): CircleLayerSpecification["paint"] {
  const spot = (wide: number, small: number) => ["case", ["==", ["get", "blurred"], 1], wide, small] as ExpressionSpecification;
  return {
    "circle-color": "#ffe9a8",
    "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, spot(2, 0.8), 3, spot(6, 1.8), 9, spot(34, 5)],
    "circle-blur": spot(1, 0.15),
    "circle-opacity": ["interpolate", ["linear"], ["zoom"], 2, spot(0.25, 0.45), 4, spot(0.45, 0.85)],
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

/** Which style layers each switch turns on and off. */
export const LAYER_IDS = {
  political: ["polity-fill", "border-soft", "border-traced", "border-sharp"],
  peoples: ["people-broad", "people-broad-edge", "people-mask", "people-fill", "people-edge", "people-hover", "people-selected"],
  sites: ["site-far", "site-close"],
} as const;

const only = (id: string, key: string, name: string): [string, FilterSpecification] => [id, ["==", ["get", key], name]];

/** Lights up what is chosen by darkening everything else, so that its own colour stays as strong as it was. */
export function showChosen(map: GLMap, chosen: { group?: string; people?: string }): void {
  if (!map.getLayer("polity-chosen")) return;
  const on = !!(chosen.group || chosen.people);
  for (const [id, f] of [only("polity-chosen", "__group", chosen.group ?? NO_MATCH), only("people-selected", "N", chosen.people ?? NO_MATCH)]) map.setFilter(id, f);
  map.setFilter("polity-dim", ["!=", ["get", "__group"], chosen.group ?? NO_MATCH]);
  map.setFilter("people-dim", ["all", NAMED, ["!=", ["get", "N"], chosen.people ?? NO_MATCH]] as FilterSpecification);
  for (const id of ["polity-dim", "people-dim"]) map.setPaintProperty(id, "fill-opacity", on ? 0.42 : 0);
}

/** The sea has its own colour in every age. */
export function showAge(map: GLMap, year: number): void {
  if (!map.getLayer("ground")) return;
  const { sea } = ageOf(year);
  map.setPaintProperty("sea", "fill-color", sea.coast);
  map.setPaintProperty("ground", "raster-hue-rotate", sea.turn);
  map.setPaintProperty("ground", "raster-saturation", sea.rich);
}

export function baseStyle(year: number): StyleSpecification {
  const { sea } = ageOf(year);
  return {
    version: 8,
    projection: { type: "globe" },
    sky: { "atmosphere-blend": 0 },
    sources: {
      borders: { type: "geojson", data: EMPTY },
      lines: { type: "geojson", data: EMPTY },
      peoples: { type: "geojson", data: EMPTY, tolerance: 0.1 },
      sites: { type: "geojson", data: EMPTY },
      water: { type: "geojson", data: asset("ground/water.json") },
      coast: { type: "vector", url: `pmtiles://${new URL(asset("data/coast.pmtiles"), window.location.href).href}` },
      ground: { type: "raster", tiles: [new URL(asset("ground/"), window.location.href).href + `{z}/{x}-{y}.${TRY ? "webp" : "avif"}`], tileSize: 512, maxzoom: TRY ? 3 : 4 },
    },
    layers: [
      { id: "land", type: "background", paint: { "background-color": LAND } },
      // Three steps up from bare land: wide labels, then dated sites, then named
      // peoples. Each hides the one before it, so the most exact thing known about
      // a place is what shows. Edges fade out over tens of kilometres, because the
      // source only knows roughly where a homeland ran, and many of them overlapped.
      { id: "people-broad", type: "fill", source: "peoples", filter: BROAD, paint: { "fill-color": "#8a5a3c", "fill-opacity": 0.45, "fill-antialias": false } },
      { id: "people-broad-edge", type: "line", layout: ROUND, source: "peoples", filter: BROAD, paint: softEdge },
      // From far out the sites show only where nothing better is drawn; close in
      // ("site-close" below) every one of them does.
      { id: "site-far", type: "circle", source: "sites", maxzoom: SITE_ZOOM, paint: sitePaint() },
      { id: "people-mask", type: "fill", source: "peoples", filter: NAMED, paint: { "fill-color": LAND, "fill-antialias": false } },
      { id: "people-fill", type: "fill", source: "peoples", filter: NAMED, paint: { "fill-color": ["get", "__color"], "fill-opacity": 0.85, "fill-antialias": false } },
      { id: "people-edge", type: "line", layout: ROUND, source: "peoples", filter: NAMED, paint: softEdge },
      { id: "people-hover", type: "fill", source: "peoples", filter: ["==", ["get", "N"], NO_MATCH], paint: { "fill-color": "#fff0c8", "fill-opacity": 0.22, "fill-antialias": false } },
      { id: "people-dim", type: "fill", source: "peoples", filter: NAMED, paint: { "fill-color": NIGHT, "fill-opacity": 0, "fill-antialias": false } },
      { id: "people-selected", type: "line", layout: ROUND, source: "peoples", filter: ["==", ["get", "N"], NO_MATCH], paint: { "line-color": GOLD, "line-width": ["interpolate", ["linear"], ["zoom"], 1, 2, 6, 4] } },
      { id: "polity-fill", type: "fill", source: "borders", paint: { "fill-color": ["get", "__color"], "fill-antialias": false } },
      { id: "polity-hover", type: "fill", source: "borders", filter: ["==", ["get", "__group"], NO_MATCH], paint: { "fill-color": "#fff0c8", "fill-opacity": 0.22, "fill-antialias": false } },
      { id: "rivers", type: "line", source: "water", layout: ROUND, filter: ["has", "r"], paint: { "line-color": RIVER, "line-opacity": 0.85, "line-width": ["interpolate", ["linear"], ["zoom"], 1, ["interpolate", ["linear"], ["get", "r"], 1, 1.5, 4, 0.5, 6, 0], 5, ["interpolate", ["linear"], ["get", "r"], 1, 3.4, 9, 0.8]] } },
      { id: "lakes", type: "fill", source: "water", filter: ["!", ["has", "r"]], paint: { "fill-color": RIVER } },
      { id: "polity-dim", type: "fill", source: "borders", paint: { "fill-color": NIGHT, "fill-opacity": 0, "fill-antialias": false } },
      {
        // An approximate border: a wide soft shadow about 25 km across on the
        // ground, which is roughly how well the source knows it. So it widens as
        // you zoom in instead of turning crisp.
        id: "border-soft", type: "line", layout: ROUND, source: "lines", filter: ["==", ["get", "D"], 0],
        paint: {
          "line-color": EDGE,
          "line-width": ["interpolate", ["exponential", 2], ["zoom"], 1, 2.4, 2.5, 4.4, 9, 230],
          "line-blur": ["interpolate", ["exponential", 2], ["zoom"], 1, 1.8, 2.5, 3.6, 9, 215],
          "line-opacity": ["interpolate", ["linear"], ["zoom"], 1, 0.75, 6, 0.6],
        },
      },
      {
        // Traced to within a kilometre or two, but nobody says from what.
        id: "border-traced", type: "line", layout: ROUND, source: "lines", filter: ["==", ["get", "D"], 2],
        paint: {
          "line-color": EDGE,
          "line-width": ["interpolate", ["exponential", 2], ["zoom"], 1, 1.4, 4, 2.6, 9, 46],
          "line-blur": ["interpolate", ["exponential", 2], ["zoom"], 1, 0.6, 4, 1.4, 9, 40],
          "line-opacity": 0.8,
        },
      },
      { id: "border-sharp", type: "line", layout: ROUND, source: "lines", filter: ["==", ["get", "D"], 1], paint: { "line-color": EDGE, "line-width": ["interpolate", ["linear"], ["zoom"], 1, 0.9, 4, 1.6, 8, 2.6] } },
      { id: "polity-chosen", type: "line", layout: ROUND, source: "borders", filter: ["==", ["get", "__group"], NO_MATCH], paint: { "line-color": GOLD, "line-width": ["interpolate", ["linear"], ["zoom"], 1, 2.4, 6, 5] } },
      { id: "sea", type: "fill", source: "coast", "source-layer": "sea", paint: { "fill-color": sea.coast, "fill-antialias": true } },
      { id: "ground", type: "raster", source: "ground", paint: { "raster-fade-duration": 0, "raster-hue-rotate": sea.turn, "raster-saturation": sea.rich } },
      { id: "shore", type: "line", layout: ROUND, source: "coast", "source-layer": "shore", paint: { "line-color": "#0a2a5e", "line-opacity": 0.55, "line-width": ["interpolate", ["linear"], ["zoom"], 1, 0.6, 6, 1.4] } },
      { id: "site-close", type: "circle", source: "sites", minzoom: SITE_ZOOM, paint: sitePaint() },
    ],
  };
}
