import type { FeatureCollection, Feature, Polygon, MultiPolygon } from "geojson";
import { asset } from "../util";
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import { groupKey, colorForGroup, tierForArea, type BorderProps } from "./palette";
import type { PolitySummary, PolityTier } from "../types";

/** What goes on the map: the states, and the inland borders between them. */
export interface Drawn {
  fc: FeatureCollection;
  /** D: 1 documented, 2 finely traced but unsourced, 0 approximate */
  lines: FeatureCollection;
}

export interface Snapshot extends Drawn {
  polities: PolitySummary[];
  /** group -> summary, for fast lookup on hover/click */
  byGroup: Map<string, PolitySummary>;
}

const cache = new Map<string, Promise<Snapshot>>();

export function loadSnapshot(fileRel: string): Promise<Snapshot> {
  let p = cache.get(fileRel);
  if (!p) {
    p = fetchSnapshot(fileRel);
    cache.set(fileRel, p);
  }
  return p;
}

/** Zoom at which the light outlines start to look simplified and the detailed ones are fetched. */
export const DETAIL_ZOOM = 4.2;

type EraTopology = Topology<{ b: GeometryCollection; l?: GeometryCollection }>;

/** One download per era, shared by every year inside it. */
const files = new Map<string, Promise<EraTopology>>();
function loadTopology(file: string): Promise<EraTopology> {
  let p = files.get(file);
  if (!p) {
    p = fetch(asset(`data/${file}`)).then((r) => {
      if (!r.ok) throw new Error(`Failed to load ${file}: ${r.status}`);
      return r.json() as Promise<EraTopology>;
    });
    p.catch(() => files.delete(file));
    files.set(file, p);
  }
  return p;
}

const eras = new Map<string, Promise<FeatureCollection>>();
export function loadEra(file: string): Promise<FeatureCollection> {
  let p = eras.get(file);
  if (!p) {
    p = loadTopology(file).then((t) => feature(t, t.objects.b) as FeatureCollection);
    p.catch(() => eras.delete(file));
    eras.set(file, p);
  }
  return p;
}

/** Only this year's shapes are turned into coordinates; an era holds thousands. */
function inYear(t: EraTopology, layer: "b" | "l", year: number): FeatureCollection {
  const all = t.objects[layer];
  if (!all) return { type: "FeatureCollection", features: [] };
  const geometries = all.geometries.filter((g) => {
    const p = g.properties as { FROM: number; TO: number };
    return p.FROM <= year && year <= p.TO;
  });
  return feature(t, { type: "GeometryCollection", geometries } as GeometryCollection) as FeatureCollection;
}

async function fetchSnapshot(fileRel: string): Promise<Snapshot> {
  const [file, y] = fileRel.split("#");
  const t = await loadTopology(file);
  const fc = inYear(t, "b", Number(y));
  const polities = summarise(fc);
  const byGroup = new Map(polities.map((p) => [p.group, p]));
  stamp(fc, byGroup);
  return { fc, lines: inYear(t, "l", Number(y)), polities, byGroup };
}

/** The same year at full detail. Several times larger, so only asked for when zoomed in. */
const detailed = new Map<string, Promise<Drawn>>();
export function loadDetail(fileRel: string): Promise<Drawn> {
  let p = detailed.get(fileRel);
  if (!p) {
    p = (async () => {
      const [file, y] = fileRel.split("#");
      const [light, t] = await Promise.all([loadSnapshot(fileRel), loadTopology(file.replace(".json", "_detail.json"))]);
      const fc = inYear(t, "b", Number(y));
      summarise(fc);
      stamp(fc, light.byGroup);
      return { fc, lines: inYear(t, "l", Number(y)) };
    })();
    p.catch(() => detailed.delete(fileRel));
    detailed.set(fileRel, p);
    // a phone scrubbing through centuries must not keep every one of them
    if (detailed.size > 6) detailed.delete(detailed.keys().next().value as string);
  }
  return p;
}

/**
 * Stamp tier and realm size onto each feature. __area is the whole realm's
 * extent, which the style uses to fade shapes too small to read at world zoom.
 */
function stamp(fc: FeatureCollection, byGroup: Map<string, PolitySummary>): void {
  for (const f of fc.features) {
    const props = f.properties as Record<string, unknown>;
    const g = props.__group as string;
    const p = g ? byGroup.get(g) : undefined;
    props.__tier = p?.tier ?? 2;
    props.__area = p?.area ?? 0;
  }
}

// --- geometry helpers (planar; relative scale only) ---

/**
 * Centroid and area of a ring in lon/lat.
 *
 * A degree of longitude narrows towards the poles, so raw deg² is not area at
 * all: it made Antarctica the largest polity in the atlas and inflated Siberia
 * past any tropical empire. Scaling by the cosine of the ring's own latitude
 * corrects that well enough for a ring of this size, and turns the number into
 * something that can honestly be called extent.
 */
function ringCentroid(ring: number[][]): [number, number, number] {
  let cx = 0, cy = 0, a = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % n];
    const cross = x1 * y2 - x2 * y1;
    a += cross;
    cx += (x1 + x2) * cross;
    cy += (y1 + y2) * cross;
  }
  a /= 2;
  if (Math.abs(a) < 1e-9) {
    let sx = 0, sy = 0;
    for (const p of ring) { sx += p[0]; sy += p[1]; }
    return [sx / ring.length, sy / ring.length, 0];
  }
  const lat = cy / (6 * a);
  const scale = Math.max(Math.cos((lat * Math.PI) / 180), 0.05);
  return [cx / (6 * a), lat, Math.abs(a) * scale];
}

function outerRings(geom: Polygon | MultiPolygon): number[][][] {
  if (geom.type === "Polygon") return [geom.coordinates[0] as number[][]];
  return (geom.coordinates as number[][][][]).map((poly) => poly[0] as number[][]);
}

/** Where an empire's name belongs, when the source gives home and colonies different names. */
const HOME: Record<string, string[]> = {
  "British Empire": ["United Kingdom", "Kingdom of Great Britain"],
  "Spanish Empire": ["Kingdom of Spain", "Iberian Union"],
  "Portuguese Empire": ["Kingdom of Portugal"],
};

interface Acc {
  /** NAME of the feature that *is* the sovereign (NAME === SUBJECTO), if present */
  coreName: string;
  color: string;
  area: number;
  homeArea: number; homeCx: number; homeCy: number;
  bestArea: number; bestCx: number; bestCy: number;
}

/**
 * Collapse polygons into one summary per sovereign. The label anchor prefers the
 * realm's home territory (the feature whose own NAME is the sovereign), so a
 * far-flung empire is labelled on its homeland rather than at the mean centre of
 * its colonies — which for a maritime empire lands in open ocean.
 */
function summarise(fc: FeatureCollection): PolitySummary[] {
  const acc = new Map<string, Acc>();

  for (const f of fc.features) {
    const props = (f.properties || {}) as BorderProps;
    const group = groupKey(props);
    const name = (props.NAME || group || "").toString();
    const color = group ? colorForGroup(group) : "transparent";
    (props as Record<string, unknown>).__group = group;
    (props as Record<string, unknown>).__color = color;
    (props as Record<string, unknown>).__name = name;
    f.properties = props as Feature["properties"];
    if (!group) continue;

    const geom = f.geometry as Polygon | MultiPolygon | null;
    if (!geom || (geom.type !== "Polygon" && geom.type !== "MultiPolygon")) continue;

    let e = acc.get(group);
    if (!e) {
      e = { coreName: "", color, area: 0, homeArea: 0, homeCx: 0, homeCy: 0, bestArea: 0, bestCx: 0, bestCy: 0 };
      acc.set(group, e);
    }
    const isHome = HOME[group]?.includes(name) ?? name === group;
    // Only the realm's own core territory may name it. Taking the first feature
    // we happened to see would label the Mongol Empire "Tibet" and the Ottomans
    // "Bulgar Khanate" — whichever vassal came first in the file.
    if (isHome && !e.coreName) e.coreName = HOME[group] ? group : name;
    for (const ring of outerRings(geom)) {
      const [cx, cy, a] = ringCentroid(ring);
      e.area += a;
      if (isHome && a > e.homeArea) { e.homeArea = a; e.homeCx = cx; e.homeCy = cy; }
      if (a > e.bestArea) { e.bestArea = a; e.bestCx = cx; e.bestCy = cy; }
    }
  }

  const out: PolitySummary[] = [];
  for (const [group, e] of acc) {
    if (e.area <= 0) continue;
    const useHome = e.homeArea > 0;
    out.push({
      group,
      name: e.coreName || group,
      color: e.color,
      tier: tierForArea(e.area) as PolityTier,
      lng: useHome ? e.homeCx : e.bestCx,
      lat: useHome ? e.homeCy : e.bestCy,
      area: e.area,
      hasHome: useHome,
    });
  }
  out.sort((a, b) => b.area - a.area);
  return out;
}
