import type { Feature, FeatureCollection, LineString, MultiLineString, MultiPolygon, Polygon, Position } from "geojson";
import { LAND, mix, tint } from "./palette";

/**
 * Who stands on each side of every border.
 *
 * The border file has lines and it has shapes, and does not say which shape is
 * on which side of a line. The map needs to know: a state glows softly along
 * its own side only, and where a border is known only roughly the two colours
 * have to melt into each other, or into bare land, instead of meeting in a line.
 */

/** D: 1 documented, 2 finely traced but unsourced, 0 approximate */
type D = 0 | 1 | 2;
type Ring = Position[];
interface Shape { color: string; group: string; name: string; box: [number, number, number, number]; rings: Ring[]; /** set on a splinter, see splinters() */ f?: Feature; bands?: Map<number, number[]> }

/** How round a ring is: 1 is a circle, near 0 is a thread. And how big, in square degrees. */
function form(r: Ring): { round: number; area: number } {
  let a = 0, p = 0;
  for (let i = 0; i + 1 < r.length; i++) { a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; p += Math.hypot(r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]); }
  a = Math.abs(a / 2);
  return { area: a, round: p ? (4 * Math.PI * a) / (p * p) : 0 };
}

/**
 * Where a source draws one state over another and the two outlines do not quite
 * agree, the lower one is left showing as a string of splinters. They are no
 * border anybody drew. Each becomes a shape of its own here, so that it can take
 * the colour of the land around it. One thin strip alone may be real and stays.
 */
function splinters(fc: FeatureCollection): void {
  const more: Feature[] = [];
  for (const f of fc.features) {
    const g = f.geometry as Polygon | MultiPolygon | null;
    if (g?.type !== "MultiPolygon" || g.coordinates.length < 6) continue;
    const thin = g.coordinates.filter((rings) => { const q = form(rings[0]); return q.area < 0.4 && q.round < 0.42; });
    if (thin.length < 5) continue;
    // where there are many, the crumbs between them are the same thing
    for (const rings of g.coordinates) if (!thin.includes(rings) && form(rings[0]).area < 0.1) thin.push(rings);
    g.coordinates = g.coordinates.filter((rings) => !thin.includes(rings));
    for (const coordinates of thin) more.push({ type: "Feature", properties: { ...f.properties, __splinter: true }, geometry: { type: "Polygon", coordinates } });
  }
  fc.features = fc.features.filter((f) => !(f.geometry?.type === "MultiPolygon" && !f.geometry.coordinates.length)).concat(more);
}

/** How far to step off a line to see who is there, in degrees. */
const STEP = 0.03;

function shapes(fc: FeatureCollection): Shape[] {
  const out: Shape[] = [];
  for (const f of fc.features) {
    const g = f.geometry as Polygon | MultiPolygon | null, color = String(f.properties?.__color ?? ""), group = String(f.properties?.__group ?? ""), name = String(f.properties?.NAME ?? "");
    if (!g || !group) continue;
    for (const rings of g.type === "Polygon" ? [g.coordinates] : g.coordinates) {
      let w = 180, s = 90, e = -180, n = -90;
      for (const [x, y] of rings[0]) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
      out.push({ color, group, name, box: [w, s, e, n], rings, f: f.properties?.__splinter ? f : undefined });
    }
  }
  return out;
}

/** Half a degree of latitude to a band. */
const BAND = 2;
/** The edges of a shape by the band they cross, so that a coast of ten thousand points is not walked for every question. */
function bands(q: Shape): Map<number, number[]> {
  if (q.bands) return q.bands;
  const out = new Map<number, number[]>();
  for (const r of q.rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [x1, y1] = r[i], [x2, y2] = r[j];
    if (y1 === y2) continue;
    for (let k = Math.floor(Math.min(y1, y2) * BAND), end = Math.floor(Math.max(y1, y2) * BAND); k <= end; k++) {
      const list = out.get(k);
      if (list) list.push(x1, y1, x2, y2); else out.set(k, [x1, y1, x2, y2]);
    }
  }
  return (q.bands = out);
}

function inside(x: number, y: number, q: Shape): boolean {
  const e = bands(q).get(Math.floor(y * BAND));
  let odd = false;
  if (e) for (let i = 0; i < e.length; i += 4) if (e[i + 1] > y !== e[i + 3] > y && x < ((e[i + 2] - e[i]) * (y - e[i + 1])) / (e[i + 3] - e[i + 1]) + e[i]) odd = !odd;
  return odd;
}

/** Brighter than the land it holds, and short of the full colour, so that a small state does not shine. */
const glow = (color: string) => (color.startsWith("#") ? mix(tint(color), color, 0.6) : LAND);

/** Only shapes near this piece of line are asked. */
const near = (all: Shape[], line: Position[]): Shape[] => {
  let w = 180, s = 90, e = -180, n = -90;
  for (const [x, y] of line) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
  return all.filter((q) => q.box[0] <= e + STEP && q.box[2] >= w - STEP && q.box[1] <= n + STEP && q.box[3] >= s - STEP);
};
const at = (list: Shape[], x: number, y: number) => list.find((q) => x >= q.box[0] && x <= q.box[2] && y >= q.box[1] && y <= q.box[3] && inside(x, y, q));

/** The shape on the left and on the right of a line, asked at its longest stretch. */
function sides(list: Shape[], line: Position[]): [Shape | undefined, Shape | undefined] {
  const long = line.slice(1).map((b, i) => ({ a: line[i], b, d: Math.hypot(b[0] - line[i][0], b[1] - line[i][1]) })).sort((p, q) => q.d - p.d).slice(0, 3);
  let l: Shape | undefined, r: Shape | undefined;
  for (const { a, b, d } of long) {
    if (!d) continue;
    const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2, dx = ((b[0] - a[0]) / d) * STEP, dy = ((b[1] - a[1]) / d) * STEP;
    l ??= at(list, x - dy, y + dx);
    r ??= at(list, x + dy, y - dx);
    if (l && r) break;
  }
  return [l, r];
}

export interface EdgeProps {
  D: D;
  /** the colour between the two sides */
  mid?: string;
  /** a side's own colour; the line then runs so that this side is on its right */
  glow?: string;
  __group?: string;
  /** between two parts of one state */
  inner?: true;
}

/** The borders again, once for the line itself and once for each state beside it. */
export function edges(fc: FeatureCollection, lines: FeatureCollection): FeatureCollection {
  splinters(fc);
  const all = shapes(fc);
  // each splinter takes the colour of the first real shape found just outside it
  const whole = all.filter((q) => !q.f);
  for (const q of all) if (q.f) {
    const [w, s, e, n] = q.box, x = (w + e) / 2, y = (s + n) / 2, o = STEP;
    for (const [px, py] of [[e + o, y], [w - o, y], [x, n + o], [x, s - o]]) {
      const by = at(whole, px, py);
      if (by) { q.f.properties!.__tint = tint(by.color); break; }
    }
  }
  const features: Feature<LineString, EdgeProps>[] = [];
  for (const f of lines.features) {
    const g = f.geometry as LineString | MultiLineString | null, d = Number(f.properties?.D ?? 0) as D;
    if (!g) continue;
    for (const line of g.type === "LineString" ? [g.coordinates] : g.coordinates) {
      if (line.length < 2) continue;
      const [l, r] = sides(near(all, line), line);
      // a splinter among others has no border; one in the open keeps it
      if ((l?.f || r?.f) && l && r) continue;
      if (l && r && l.group === r.group && l.name === r.name) continue;
      const add = (coordinates: Position[], properties: EdgeProps) => features.push({ type: "Feature", properties, geometry: { type: "LineString", coordinates } });
      add(line, { D: d, mid: mix(l ? tint(l.color) : LAND, r ? tint(r.color) : LAND, 0.5), ...(l && r && l.group === r.group ? { inner: true } : {}) });
      // a line inside one state, between its own parts, needs no glow
      if (l && r && l.group === r.group) continue;
      if (r) add(line, { D: d, glow: glow(r.color), __group: r.group });
      if (l) add([...line].reverse(), { D: d, glow: glow(l.color), __group: l.group });
    }
  }
  return { type: "FeatureCollection", features };
}
