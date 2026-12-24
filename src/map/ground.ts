import type maplibregl from "maplibre-gl";
import type { PointLike } from "maplibre-gl";
import type { FeatureCollection, Feature } from "geojson";
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import { getJson } from "../data/fetch";
import { colorForPeople, loadColours } from "./palette";
import type { PeopleInfo, SiteInfo, Selection } from "../types";

/**
 * What fills the land no state is recorded on: homelands of named peoples, then
 * dated sites. Files are split by period and fetched when that period is shown.
 */
interface Part { from: number; to: number; file: string }

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

function once<T>(load: (key: string) => Promise<T>): (key: string) => Promise<T> {
  const kept = new Map<string, Promise<T>>();
  return (key) => {
    let p = kept.get(key);
    if (!p) {
      p = load(key);
      p.catch(() => kept.delete(key));
      kept.set(key, p);
      // a phone scrubbing through centuries must not keep every one of them
      if (kept.size > 8) kept.delete(kept.keys().next().value as string);
    }
    return p;
  };
}

const json = once((file: string) => getJson<any>(`data/${file}`));

async function partFor(kind: "peoples" | "sites", year: number): Promise<string | undefined> {
  const parts = (await json(`${kind}/index.json`)) as Part[];
  return parts.find((p) => p.from <= year && year <= p.to)?.file;
}

export async function loadPeoples(year: number): Promise<FeatureCollection> {
  const file = await partFor("peoples", year);
  if (!file) return EMPTY;
  const [t] = (await Promise.all([json(file), loadColours().catch(() => {})])) as [Topology<{ p: GeometryCollection }>, unknown];
  const geometries = t.objects.p.geometries.filter((g) => {
    const p = g.properties as { FROM: number; TO: number };
    return p.FROM <= year && year <= p.TO;
  });
  const fc = feature(t, { type: "GeometryCollection", geometries } as GeometryCollection) as FeatureCollection;
  for (const f of fc.features) {
    const p = f.properties as Record<string, unknown>;
    p.__color = colorForPeople(String(p.N));
  }
  return fc;
}

/** x, y, blurred, name, country, how many sites, lab number, [from, to, samples][] */
type SiteRow = [number, number, 0 | 1, string, string, number, string, [number, number, number][]];

async function sitesOf(year: number): Promise<SiteRow[]> {
  const file = await partFor("sites", year);
  if (!file) return [];
  return ((await json(file)) as SiteRow[]).filter((s) => s[7].some(([a, b]) => a <= year && year <= b));
}

export async function loadSites(year: number): Promise<FeatureCollection> {
  const features = (await sitesOf(year)).map((s): Feature => {
    const span = s[7].find(([a, b]) => a <= year && year <= b)!;
    return {
      type: "Feature",
      geometry: { type: "Point", coordinates: [s[0], s[1]] },
      properties: { blurred: s[2], name: s[3], country: s[4], sites: s[5], lab: s[6], from: span[0], to: span[1], samples: span[2] },
    };
  });
  return { type: "FeatureCollection", features };
}

/** Puts one year's peoples and sites on a map, dropping answers that arrive too late. */
/** An old browser that cannot read the light tiles gets the heavier ones. */
export function heavyGroundIfNeeded(map: maplibregl.Map): void {
  map.on("error", (e) => {
    if ((e as unknown as { sourceId?: string }).sourceId !== "ground") return;
    const src = map.getSource("ground") as maplibregl.RasterTileSource | undefined;
    if (src?.tiles?.[0].endsWith(".avif")) src.setTiles([src.tiles[0].replace(/avif$/, "webp")]);
  });
}

export class GroundPainter {
  private seq = 0;
  constructor(private map: maplibregl.Map, private done: () => void = () => {}) {}

  async show(year: number): Promise<void> {
    const seq = ++this.seq;
    const [peoples, sites] = await Promise.all([loadPeoples(year).catch(() => EMPTY), loadSites(year).catch(() => EMPTY)]);
    if (seq !== this.seq) return;
    (this.map.getSource("peoples") as maplibregl.GeoJSONSource | undefined)?.setData(peoples);
    (this.map.getSource("sites") as maplibregl.GeoJSONSource | undefined)?.setData(sites);
    this.done();
  }
}

export function peopleFrom(p: Record<string, unknown>): PeopleInfo {
  const s = (k: string) => (p[k] === undefined ? undefined : String(p[k]));
  return {
    name: String(p.N), kind: String(p.K) as PeopleInfo["kind"], from: Number(p.FROM), to: Number(p.TO),
    lng: Number(p.X), lat: Number(p.Y), km2: Number(p.A), color: String(p.__color ?? "#888"),
    undated: p.U !== undefined, maps: s("M"), ohm: s("O"), qid: s("Q"), wp: s("WP"), english: s("EN"),
  };
}

/** What to write on the map: the source's own name, unless it is too long to fit. */
export function shortName(p: PeopleInfo): string {
  if (p.name.length <= 24) return p.name;
  if (p.english) return p.english;
  const inner = /\(([^)/]+)/.exec(p.name)?.[1].trim();
  return inner && inner.length < p.name.length ? inner : p.name;
}

/** Every homeland at a point, smallest first: the most particular answer leads. */
export function peoplesUnder(map: maplibregl.Map, point: PointLike): PeopleInfo[] {
  if (!map.getLayer("people-fill")) return [];
  const hits = map.queryRenderedFeatures(point, { layers: ["sea", "people-fill", "people-broad"] });
  if (!hits.length || hits[0].layer.id === "sea") return [];
  const out = new Map<string, PeopleInfo>();
  for (const h of hits) {
    if (h.layer.id === "sea") continue;
    const p = peopleFrom(h.properties);
    out.set(`${p.name}|${p.from}`, p);
  }
  return [...out.values()].sort((a, b) => Number(a.kind === "broad") - Number(b.kind === "broad") || a.km2 - b.km2);
}

export function siteUnder(map: maplibregl.Map, point: maplibregl.Point): SiteInfo | null {
  const layers = ["site-close", "site-far"].filter((l) => map.getLayer(l));
  const near = map.queryRenderedFeatures([[point.x - 5, point.y - 5], [point.x + 5, point.y + 5]], { layers })[0];
  if (!near) return null;
  // from far out a site lies under whatever covers it, so it cannot be clicked there either
  if (near.layer.id === "site-far" && map.queryRenderedFeatures(point, { layers: ["sea", "polity-fill", "people-fill"].filter((l) => map.getLayer(l)) }).length) return null;
  const [lng, lat] = (near.geometry as GeoJSON.Point).coordinates;
  const p = near.properties;
  return {
    name: String(p.name || ""), country: String(p.country || ""), sites: Number(p.sites), lab: String(p.lab || ""),
    from: Number(p.from), to: Number(p.to), samples: Number(p.samples), blurred: Number(p.blurred) === 1, lng, lat,
  };
}

const rad = Math.PI / 180;
function km(a: [number, number], b: [number, number]): number {
  const s = Math.sin(((b[1] - a[1]) * rad) / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(((b[0] - a[0]) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(s)));
}

function inside(x: number, y: number, rings: number[][][]): boolean {
  let odd = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) odd = !odd;
    }
  }
  return odd;
}

/** Why there is nothing here: no source, or no sign that anyone had arrived yet. */
export async function whyBlank(lng: number, lat: number, year: number): Promise<Extract<Selection, { kind: "blank" }>> {
  const base = { kind: "blank" as const, lng, lat, year };
  if (lat < -60) return { ...base, why: "antarctica" };
  const late = (await json("sites/first.json").catch(() => [])) as { first: number; what: string; rings: number[][][] }[];
  const isle = late.find((i) => year < i.first && inside(lng, lat, i.rings));
  if (isle) return { ...base, why: "not-yet", first: isle.first, what: isle.what };
  let best: { name: string; km: number } | undefined;
  for (const s of await sitesOf(year).catch(() => [])) {
    const d = km([lng, lat], [s[0], s[1]]);
    if (!s[2] && s[3] && d < (best?.km ?? 500)) best = { name: s[3], km: Math.round(d) };
  }
  return { ...base, why: "no-source", near: best };
}
