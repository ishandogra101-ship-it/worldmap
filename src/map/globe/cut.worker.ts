/// <reference lib="webworker" />
/**
 * Turns the shapes of the map into triangles and line pieces, away from the
 * page, so that dragging the dial or the globe never waits for it.
 */
import earcut from "earcut";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import type { FeatureCollection, MultiPolygon, Polygon, Position } from "geojson";
import { PMTiles } from "pmtiles";
import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";
import { borders } from "../sides";

export type Ask =
  | { k: "year"; url: string; year: number; land: string }
  | { k: "peoples"; url: string; year: number }
  | { k: "coast"; url: string; z: number; tiles: [number, number][] }
  | { k: "lakes"; url: string };

/** Corners as [lng, lat, number], triangles as places in that list, and line pieces as [lng, lat, lng, lat, kind]. */
export interface Cut { v: Float32Array; i: Uint32Array; s: Float32Array; names: string[] }

const files = new Map<string, Promise<any>>();
function json(url: string): Promise<any> {
  let p = files.get(url);
  if (!p) {
    p = (async () => {
      for (let n = 1; ; n++) {
        try {
          const r = await fetch(url);
          if (!r.ok) throw new Error(`${url}: ${r.status}`);
          return await r.json();
        } catch (e) {
          if (n >= 3) throw e;
          await new Promise((f) => setTimeout(f, 500 * n * n));
        }
      }
    })();
    p.catch(() => files.delete(url));
    files.set(url, p);
    // a phone going through the centuries must not keep every one of them
    if (files.size > 5) files.delete(files.keys().next().value as string);
  }
  return p;
}

class Heap {
  v: number[] = []; i: number[] = []; s: number[] = [];
  /** `extra` is what every corner carries beside its place. */
  add(g: Polygon | MultiPolygon, ...extra: number[]): void {
    const wide = 2 + extra.length;
    for (const rings of g.type === "Polygon" ? [g.coordinates] : g.coordinates) {
      const flat: number[] = [], holes: number[] = [], from = this.v.length / wide;
      for (const [k, r] of rings.entries()) {
        if (k) holes.push(flat.length / 2);
        const end = r.length - 1;
        for (let n = 0; n < end; n++) flat.push(r[n][0], r[n][1]);
      }
      for (const t of earcut(flat, holes)) this.i.push(from + t);
      for (let n = 0; n < flat.length; n += 2) this.v.push(flat[n], flat[n + 1], ...extra);
    }
  }
  line(l: Position[], ...extra: number[]): void {
    for (let n = 0; n + 1 < l.length; n++) this.s.push(l[n][0], l[n][1], l[n + 1][0], l[n + 1][1], ...extra);
  }
  done(names: string[] = []): Cut { return { v: new Float32Array(this.v), i: new Uint32Array(this.i), s: new Float32Array(this.s), names }; }
}

function inYear(t: Topology, layer: string, year: number): FeatureCollection {
  const all = t.objects[layer] as GeometryCollection | undefined;
  if (!all) return { type: "FeatureCollection", features: [] };
  const geometries = all.geometries.filter((g) => { const p = g.properties as { FROM: number; TO: number }; return p.FROM <= year && year <= p.TO; });
  return feature(t, { type: "GeometryCollection", geometries } as GeometryCollection) as FeatureCollection;
}

/** Whether a spot is in the sea, from the picture of how far every spot is from the coast: 128 is the coast itself. */
let sea: Promise<(x: number, y: number) => boolean> | null = null;
const seaOf = (url: string) => (sea ??= (async () => {
  const w = 2048, h = 1024, g = new OffscreenCanvas(w, h).getContext("2d")!;
  g.drawImage(await createImageBitmap(await (await fetch(url)).blob()), 0, 0, w, h);
  const all = g.getImageData(0, 0, w, h).data, at = new Uint8Array(w * h).map((_, i) => all[i * 4]);
  return (x: number, y: number) => at[Math.max(0, Math.min(h - 1, Math.floor(((90 - y) / 180) * h))) * w + (((Math.floor(((x + 180) / 360) * w) % w) + w) % w)] < 128;
})().catch(() => () => false)); // an old browser cannot read pictures here: then a few beaches keep a line

async function year(url: string, y: number, land: string): Promise<Cut> {
  const t = (await json(url)) as Topology, fc = inYear(t, "b", y), heap = new Heap(), ids = new Map<string, number>();
  for (const f of fc.features) f.properties = { ...f.properties, __group: String(f.properties?.SUBJECTO || f.properties?.NAME || "").trim() };
  for (const { line, kind } of borders(fc, inYear(t, "l", y), await seaOf(land))) heap.line(line, kind);
  for (const f of fc.features) {
    const g = f.properties!.__group as string;
    if (!g || !f.geometry) continue;
    if (!ids.has(g)) ids.set(g, ids.size + 1);
    heap.add(f.geometry as Polygon | MultiPolygon, ids.get(g)!);
  }
  return heap.done([...ids.keys()]);
}

/** Wide names first and small homelands last, so that the most exact thing known about a place is what shows. */
async function peoples(url: string, y: number): Promise<Cut> {
  const fc = inYear((await json(url)) as Topology, "p", y), heap = new Heap(), names: string[] = [];
  const order = (p: any) => (p.K === "broad" ? 1e12 : 0) + Number(p.A || 0);
  for (const f of fc.features.sort((a, b) => order(b.properties) - order(a.properties))) {
    if (!f.geometry) continue;
    names.push(String(f.properties!.N));
    const g = f.geometry as Polygon | MultiPolygon;
    heap.add(g, names.length);
    for (const rings of g.type === "Polygon" ? [g.coordinates] : g.coordinates) for (const r of rings) heap.line(r, 3);
  }
  return heap.done(names);
}

let shore: PMTiles | null = null;
async function coast(url: string, z: number, tiles: [number, number][]): Promise<Cut> {
  shore ??= new PMTiles(url);
  const heap = new Heap(), n = 2 ** z;
  await Promise.all(tiles.map(async ([x, y]) => {
    const got = await shore!.getZxy(z, ((x % n) + n) % n, y);
    const sea = got && new VectorTile(new Pbf(new Uint8Array(got.data))).layers.sea;
    if (sea) for (let k = 0; k < sea.length; k++) {
      const g = sea.feature(k).toGeoJSON(((x % n) + n) % n, y, z).geometry;
      if (g.type === "Polygon" || g.type === "MultiPolygon") heap.add(g, 1);
    }
  }));
  return heap.done();
}

/** Each corner carries the first and the last year of its lake. */
async function lakes(url: string): Promise<Cut> {
  const heap = new Heap();
  for (const f of ((await json(url)) as FeatureCollection).features) {
    const g = f.geometry as Polygon | MultiPolygon, from = f.properties?.f ?? -9999, to = f.properties?.t ?? 9999;
    heap.add(g, from, to);
    if (from > 1800 || to < 9999) for (const rings of g.type === "Polygon" ? [g.coordinates] : g.coordinates) heap.line(rings[0], from, to);
  }
  return heap.done();
}

self.onmessage = async (e: MessageEvent<Ask & { id: number }>) => {
  const a = e.data;
  try {
    const cut = await (a.k === "year" ? year(a.url, a.year, a.land) : a.k === "peoples" ? peoples(a.url, a.year) : a.k === "coast" ? coast(a.url, a.z, a.tiles) : lakes(a.url));
    (self as unknown as Worker).postMessage({ id: a.id, cut }, [cut.v.buffer, cut.i.buffer, cut.s.buffer]);
  } catch (err) {
    self.postMessage({ id: a.id, error: String(err) });
  }
};
