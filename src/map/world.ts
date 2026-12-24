import type { Map as GLMap, PointLike } from "maplibre-gl";
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";
import { onGlobe } from "./frame";
import { globeOf } from "./globe/layer";

/**
 * What stands where on a map, asked of the shapes themselves. The globe is
 * painted by the graphics card, which cannot be asked.
 */
interface Piece { f: Feature; w: number; s: number; e: number; n: number; rings: number[][][] }

function pieces(fc: FeatureCollection): Piece[] {
  const out: Piece[] = [];
  for (const f of fc.features) {
    const g = f.geometry as Polygon | MultiPolygon | null;
    if (!g) continue;
    for (const rings of g.type === "Polygon" ? [g.coordinates] : g.coordinates) {
      const p: Piece = { f, w: 180, s: 90, e: -180, n: -90, rings };
      for (const [x, y] of rings[0]) { if (x < p.w) p.w = x; if (x > p.e) p.e = x; if (y < p.s) p.s = y; if (y > p.n) p.n = y; }
      out.push(p);
    }
  }
  return out;
}

function within(p: Piece, x: number, y: number): boolean {
  if (x < p.w || x > p.e || y < p.s || y > p.n) return false;
  let odd = false;
  for (const r of p.rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) odd = !odd;
  }
  return odd;
}

interface World { states: Piece[]; peoples: Piece[]; year: number | null }
const worlds = new WeakMap<GLMap, World>();
const worldOf = (map: GLMap): World => { let w = worlds.get(map); if (!w) worlds.set(map, (w = { states: [], peoples: [], year: null })); return w; };

export function setStates(map: GLMap, fc: FeatureCollection, year: number): void { const w = worldOf(map); w.states = pieces(fc); w.year = year; }
export function setPeoples(map: GLMap, fc: FeatureCollection): void { worldOf(map).peoples = pieces(fc); }
/** The year whose states can be asked for, or null if none are there yet. */
export const statesOf = (map: GLMap): number | null => worldOf(map).year;
export const stateNames = (map: GLMap): string[] => [...new Set(worldOf(map).states.map((p) => String(p.f.properties?.NAME)))];

const wrap = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180;

/** How far a spot is inland: one byte for each spot of a flat picture, 128 at the coast. */
let coast: { a: Uint8ClampedArray; w: number; h: number } | null = null;
export function readCoast(b: ImageBitmap): void {
  const w = 2048, h = 1024, c = Object.assign(document.createElement("canvas"), { width: w, height: h }).getContext("2d", { willReadFrequently: true });
  if (!c) return;
  c.drawImage(b, 0, 0, w, h);
  coast = { a: c.getImageData(0, 0, w, h).data, w, h };
}

/** Whether a spot is in the open sea. Close in the true coast answers, from afar a picture of it. */
export function atSea(map: GLMap, lng: number, lat: number): boolean {
  const near = globeOf(map)?.shore;
  const x = wrap(lng);
  if (near && map.getZoom() > 3.4) {
    const [w, s, dw, dh] = near.box, dx = (((x - w) % 360) + 360) % 360;
    if (dx <= dw && lat >= s && lat <= s + dh) {
      const { v, i } = near.cut;
      for (let k = 0; k < i.length; k += 3) {
        const a = i[k] * 3, b = i[k + 1] * 3, c = i[k + 2] * 3;
        const ay = v[a + 1], by = v[b + 1], cy = v[c + 1];
        if ((ay > lat && by > lat && cy > lat) || (ay < lat && by < lat && cy < lat)) continue;
        const ax = v[a], bx = v[b], cx = v[c];
        for (const X of [x, x + 360, x - 360]) {
          const p = (bx - ax) * (lat - ay) - (by - ay) * (X - ax), q = (cx - bx) * (lat - by) - (cy - by) * (X - bx), r = (ax - cx) * (lat - cy) - (ay - cy) * (X - cx);
          if ((p >= 0 && q >= 0 && r >= 0) || (p <= 0 && q <= 0 && r <= 0)) return true;
        }
      }
      return false;
    }
  }
  if (!coast) return false;
  const cx = Math.min(coast.w - 1, Math.floor(((x + 180) / 360) * coast.w)), cy = Math.max(0, Math.min(coast.h - 1, Math.floor(((90 - lat) / 180) * coast.h)));
  return coast.a[(cy * coast.w + cx) * 4] < 126;
}

/** The state that holds a spot of the ground. */
export function stateAt(map: GLMap, lng: number, lat: number): Feature | null {
  const x = wrap(lng);
  // where one shape lies over another the later one is on top
  const list = worldOf(map).states;
  for (let i = list.length - 1; i >= 0; i--) if (list[i].f.properties?.__group && within(list[i], x, lat)) return list[i].f;
  return null;
}

/** The state under a spot of the screen, or nothing if that is the sea or the sky. */
export function stateUnder(map: GLMap, point: PointLike): Feature | null {
  if (!onGlobe(map, point)) return null;
  const { lng, lat } = map.unproject(point);
  return atSea(map, lng, lat) ? null : stateAt(map, lng, lat);
}

export function homelandsUnder(map: GLMap, point: PointLike): Feature[] {
  if (!onGlobe(map, point)) return [];
  const { lng, lat } = map.unproject(point), x = wrap(lng);
  if (atSea(map, lng, lat)) return [];
  return [...new Set(worldOf(map).peoples.filter((p) => within(p, x, lat)).map((p) => p.f))];
}
