import maplibregl, { type CircleLayerSpecification, type FilterSpecification, type LineLayerSpecification, type ExpressionSpecification, type Map as GLMap, type PointLike, type StyleSpecification } from "maplibre-gl";
import { Protocol } from "pmtiles";
import { asset } from "../util";

// The coastline is one file; this lets the map ask for just the pieces it shows.
maplibregl.addProtocol("pmtiles", new Protocol().tile);

/** Filter sentinel meaning "match nothing" for the hover/selection layers. */
export const NO_MATCH = "__none__";

export interface MapTheme {
  ocean: string;
  land: string;
  landLine: string;
  boundary: string;
  selected: string;
}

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

export const MAP_THEMES: Record<"dark" | "light", MapTheme> = {
  dark: {
    ocean: "#0b1219",
    land: "#232932",
    landLine: "#3a424e",
    boundary: "rgba(255,255,255,0.42)",
    selected: "#f2f5f9",
  },
  light: {
    ocean: "#d7e2e8",
    land: "#f7f5f1",
    landLine: "#cfc8bb",
    boundary: "rgba(24,26,32,0.48)",
    selected: "#14171c",
  },
};

/**
 * A deliberately blank base: ocean, landmass, and whatever history we draw on
 * top. No modern place names or modern country lines bleeding through an ancient
 * map, and no tile-vendor styling. Text is rendered as DOM labels, so the style
 * needs no glyph server.
 */
/**
 * How much of its normal weight a realm keeps at world zoom.
 *
 * Most snapshots are dominated by realms too small to read at that scale — 461
 * of the 566 mapped in 1700 fall under 8 of these units, against France at 44
 * and the Netherlands at 168 — and drawing them all at full strength turns a
 * continent into coloured static. Ramping rather than cutting means no visible
 * edge between what fades and what does not.
 */
/**
 * Round joins and caps on every line in the style.
 *
 * MapLibre defaults to a miter join, which meets two segments at a point. On a
 * coastline that is a chain of short segments turning sharply, every one of
 * those points is a hard corner, and at the angles historical boundaries
 * actually make it reads as faceted and spiky however much geometry is behind
 * it. It is the reason the map still looked cornered after the vendoring was
 * rebuilt at three and a half times the detail: more vertices meant more
 * corners, drawn just as sharply.
 *
 * Round is the cartographic default for a reason. It costs nothing.
 */
const EMPTY = { type: "FeatureCollection" as const, features: [] };

const ROUND_JOINS = { "line-join": "round", "line-cap": "round" } as const;

const AREA_FADE: ExpressionSpecification = [
  "interpolate", ["linear"], ["get", "__area"],
  4, 0.3,
  35, 1,
];

/** Picks a value by the feature's tier. Usable inside a zoom stop. */
function byTier(major: number, regional: number, minor: number): ExpressionSpecification {
  return [
    "case",
    ["==", ["get", "__tier"], 0], major,
    ["==", ["get", "__tier"], 1], regional,
    minor,
  ] as ExpressionSpecification;
}

/** From here in, dated sites are drawn over states and peoples too. */
const SITE_ZOOM = 5;

/** A blurred location is a wide faint patch, not a point: the source hid where it really is. */
function sitePaint(dark: boolean): CircleLayerSpecification["paint"] {
  const spot = (wide: number, small: number) => ["case", ["==", ["get", "blurred"], 1], wide, small] as ExpressionSpecification;
  return {
    "circle-color": dark ? "#d9b778" : "#8a5a1c",
    "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, spot(2.6, 1.1), 3, spot(6, 1.9), 9, spot(34, 5)],
    "circle-blur": spot(1, 0.15),
    "circle-opacity": spot(0.45, 0.8),
  };
}

const BROAD: FilterSpecification = ["==", ["get", "K"], "broad"];
const NAMED: FilterSpecification = ["!=", ["get", "K"], "broad"];

function softEdge(land: string): LineLayerSpecification["paint"] {
  return {
    "line-color": land,
    "line-width": ["interpolate", ["exponential", 2], ["zoom"], 1, 1.6, 3, 5, 9, 300],
    // half the width: solid on the outline itself, gone by the edge of the band
    "line-blur": ["interpolate", ["exponential", 2], ["zoom"], 1, 0.8, 3, 2.5, 9, 150],
    // homelands that overlap would otherwise be cut up by each other's edges
    "line-opacity": ["case", ["has", "U"], 0.4, 0.9],
  };
}

/** Which style layers each switch in the legend turns on and off. */
export const LAYER_IDS = {
  political: ["polity-mask", "polity-fill", "border-soft", "border-traced", "border-sharp"],
  peoples: ["people-broad", "people-broad-edge", "people-mask", "people-fill", "people-edge", "people-hover", "people-selected"],
  sites: ["site-far", "site-close"],
} as const;

export function baseStyle(theme: "dark" | "light"): StyleSpecification {
  const t = MAP_THEMES[theme];
  const dark = theme === "dark";
  return {
    version: 8,
    sources: {
      borders: { type: "geojson", data: EMPTY },
      lines: { type: "geojson", data: EMPTY },
      peoples: { type: "geojson", data: EMPTY, tolerance: 0.1 },
      sites: { type: "geojson", data: EMPTY },
      coast: { type: "vector", url: `pmtiles://${new URL(asset("data/coast.pmtiles"), window.location.href).href}` },
    },
    layers: [
      { id: "land", type: "background", paint: { "background-color": t.land } },
      // Three steps up from bare land: wide labels, then dated sites, then named
      // peoples. Each hides the one before it, so the most exact thing known about
      // a place is what shows. Edges fade out over tens of kilometres, because the
      // source only knows roughly where a homeland ran, and many of them overlapped.
      {
        id: "people-broad",
        type: "fill",
        source: "peoples",
        filter: BROAD,
        paint: { "fill-color": dark ? "#8b919b" : "#8d8778", "fill-opacity": dark ? 0.13 : 0.16, "fill-antialias": false },
      },
      { id: "people-broad-edge", type: "line", layout: ROUND_JOINS, source: "peoples", filter: BROAD, paint: softEdge(t.land) },
      // From far out the sites show only where nothing better is drawn; close in
      // ("site-close" below) every one of them does.
      { id: "site-far", type: "circle", source: "sites", maxzoom: SITE_ZOOM, paint: sitePaint(dark) },
      { id: "people-mask", type: "fill", source: "peoples", filter: NAMED, paint: { "fill-color": t.land, "fill-antialias": false } },
      {
        id: "people-fill",
        type: "fill",
        source: "peoples",
        filter: NAMED,
        paint: { "fill-color": ["get", "__color"], "fill-opacity": dark ? 0.24 : 0.22, "fill-antialias": false },
      },
      { id: "people-edge", type: "line", layout: ROUND_JOINS, source: "peoples", filter: NAMED, paint: softEdge(t.land) },
      {
        id: "people-hover",
        type: "fill",
        source: "peoples",
        filter: ["==", ["get", "N"], NO_MATCH],
        paint: { "fill-color": t.selected, "fill-opacity": 0.09, "fill-antialias": false },
      },
      {
        id: "people-selected",
        type: "fill",
        source: "peoples",
        filter: ["==", ["get", "N"], NO_MATCH],
        paint: { "fill-color": t.selected, "fill-opacity": 0.2, "fill-antialias": false },
      },
      // states come first: plain land under them hides whatever lies below
      { id: "polity-mask", type: "fill", source: "borders", paint: { "fill-color": t.land, "fill-antialias": false } },
      {
        id: "polity-fill",
        type: "fill",
        source: "borders",
        paint: {
          "fill-color": ["get", "__color"],
          // Weight by tier: large realms sit forward, minor ones recede.
          //
          // The smallest tier also recedes with scale. Some snapshots map a
          // region as hundreds of separate peoples — Australia in 1700 is the
          // clearest case — and at world zoom that reads as coloured static
          // rather than as territory. Fading it toward the land lets the
          // continent hold together until the view is close enough to tell the
          // groups apart, at which point each returns to its own colour.
          // ["zoom"] is only legal as the input to a top-level interpolate, so the
          // per-feature choice lives inside each stop rather than wrapping it.
          //
          // The three bands were 0.52 / 0.38 / 0.26 — a two-to-one range across
          // which a world power and a mid-sized state read as the same object,
          // so a map of 1850 had no focus anywhere. Widening the range gives
          // the top band ownership of the eye and lets the rest recede, which
          // is what carries scale here: weight, never louder hue.
          "fill-opacity": [
            "interpolate", ["linear"], ["zoom"],
            1.4, ["*", byTier(dark ? 0.60 : 0.52, dark ? 0.34 : 0.31, dark ? 0.19 : 0.18), AREA_FADE],
            3.2, byTier(dark ? 0.60 : 0.52, dark ? 0.36 : 0.33, dark ? 0.26 : 0.24),
          ],
          // no hairline round each state: the borders are drawn on their own
          "fill-antialias": false,
        },
      },
      {
        // An approximate border: the two colours fade into a band of plain land
        // about 25 km wide on the ground, which is roughly how well the source
        // knows it. So it widens as you zoom in instead of turning crisp.
        id: "border-soft",
        type: "line",
        layout: ROUND_JOINS,
        source: "lines",
        filter: ["==", ["get", "D"], 0],
        paint: {
          "line-color": t.land,
          "line-width": ["interpolate", ["exponential", 2], ["zoom"], 1, 1.6, 2.5, 3.2, 9, 230],
          "line-blur": ["interpolate", ["exponential", 2], ["zoom"], 1, 1.0, 2.5, 2.4, 9, 200],
          "line-opacity": 0.9,
        },
      },
      {
        // Traced to within a kilometre or two, but nobody says from what.
        id: "border-traced",
        type: "line",
        layout: ROUND_JOINS,
        source: "lines",
        filter: ["==", ["get", "D"], 2],
        paint: {
          "line-color": t.land,
          "line-width": ["interpolate", ["exponential", 2], ["zoom"], 1, 1.0, 4, 2.0, 9, 46],
          "line-blur": ["interpolate", ["exponential", 2], ["zoom"], 1, 0.5, 4, 1.2, 9, 40],
          "line-opacity": 0.9,
        },
      },
      {
        id: "border-sharp",
        type: "line",
        layout: ROUND_JOINS,
        source: "lines",
        filter: ["==", ["get", "D"], 1],
        paint: {
          "line-color": t.boundary,
          "line-width": ["interpolate", ["linear"], ["zoom"], 1, 0.6, 4, 1.1, 8, 1.8],
        },
      },
      {
        id: "polity-hover",
        type: "fill",
        source: "borders",
        filter: ["==", ["get", "__group"], NO_MATCH],
        paint: { "fill-color": t.selected, "fill-opacity": 0.1, "fill-antialias": false },
      },
      {
        id: "polity-selected",
        type: "fill",
        source: "borders",
        filter: ["==", ["get", "__group"], NO_MATCH],
        paint: { "fill-color": t.selected, "fill-opacity": 0.24, "fill-antialias": false },
      },
      { id: "sea", type: "fill", source: "coast", "source-layer": "sea", paint: { "fill-color": t.ocean, "fill-antialias": false } },
      {
        id: "shore",
        type: "line",
        layout: ROUND_JOINS,
        source: "coast",
        "source-layer": "shore",
        paint: { "line-color": t.landLine, "line-width": 0.7 },
      },
      { id: "site-close", type: "circle", source: "sites", minzoom: SITE_ZOOM, paint: sitePaint(dark) },
    ],
  };
}
