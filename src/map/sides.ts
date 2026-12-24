import type { Feature, FeatureCollection, LineString, MultiLineString, MultiPolygon, Polygon, Position } from "geojson";

/**
 * What kind of line every border is.
 *
 * The border file has lines and it has shapes, and does not say which shape is
 * on which side of a line. The map needs to know, because a line between two
 * parts of one state is not a border, and a splinter is no state at all.
 *
 * Runs in a worker (globe/cut.worker.ts): it takes a tenth of a second.
 */

type Ring = Position[];
interface Shape { group: string; name: string; box: [number, number, number, number]; rings: Ring[]; /** set on a splinter, see splinters() */ f?: Feature; bands?: Map<number, number[]> }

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
    const g = f.geometry as Polygon | MultiPolygon | null, group = String(f.properties?.__group ?? ""), name = String(f.properties?.NAME ?? "");
    if (!g || !group) continue;
    for (const rings of g.type === "Polygon" ? [g.coordinates] : g.coordinates) {
      let w = 180, s = 90, e = -180, n = -90;
      for (const [x, y] of rings[0]) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
      out.push({ group, name, box: [w, s, e, n], rings, f: f.properties?.__splinter ? f : undefined });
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

/** rough: known only to within 25 km or so. sharp: from a source that draws it. inner: between two parts of one state. */
export const ROUGH = 0, SHARP = 1, INNER = 2;

type Seg = { a: Position; b: Position; kind: number; done?: true; /** a state on one side only */ lone?: boolean };
const key = (p: Position) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;
const long = (l: Seg[]) => l.reduce((t, { a, b }) => t + Math.hypot((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]), 0);

/** The file draws its rough lines straighter than the edge of the state. This is as far as the two can part, in degrees. */
const PART = 0.075, CELL = 0.5;

/** Finds the edges of states that a rough line stands for. */
function along(rough: Position[][]): (x: number, y: number) => boolean {
  const cells = new Map<string, number[]>();
  for (const l of rough) for (let i = 0; i + 1 < l.length; i++) {
    const [x1, y1] = l[i], [x2, y2] = l[i + 1];
    for (let cx = Math.floor((Math.min(x1, x2) - PART) / CELL); cx <= Math.floor((Math.max(x1, x2) + PART) / CELL); cx++) for (let cy = Math.floor((Math.min(y1, y2) - PART) / CELL); cy <= Math.floor((Math.max(y1, y2) + PART) / CELL); cy++) {
      const k = `${cx},${cy}`, list = cells.get(k);
      if (list) list.push(x1, y1, x2, y2); else cells.set(k, [x1, y1, x2, y2]);
    }
  }
  return (x, y) => {
    const c = cells.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`);
    if (c) for (let i = 0; i < c.length; i += 4) {
      const dx = c[i + 2] - c[i], dy = c[i + 3] - c[i + 1], t = Math.max(0, Math.min(1, ((x - c[i]) * dx + (y - c[i + 1]) * dy) / (dx * dx + dy * dy || 1)));
      if (Math.hypot(x - c[i] - dx * t, y - c[i + 1] - dy * t) < PART) return true;
    }
    return false;
  };
}

/**
 * One border often changes from documented to rough and back every few
 * kilometres, which would look like a string of beads. A short documented piece
 * inside a rough border is drawn as rough. A very short rough piece that is held
 * at both ends by documented ones cannot stray, and is drawn like them.
 */
function calm(segs: Seg[]): void {
  const at = new Map<string, Seg[]>();
  for (const s of segs) for (const k of [key(s.a), key(s.b)]) { const l = at.get(k); if (l) l.push(s); else at.set(k, [s]); }
  for (const [kind, other, most] of [[ROUGH, SHARP, 0.15], [SHARP, ROUGH, 0.8]] as const) {
    for (const s of segs) delete s.done;
    for (const first of segs) {
      if (first.done || first.kind !== kind) continue;
      const run = [first], ends: string[] = [];
      first.done = true;
      for (const from of [first.a, first.b]) {
        let k = key(from);
        for (let last = first; ; ) {
          const next = at.get(k)!.filter((q) => q !== last);
          if (next.length !== 1 || next[0].kind !== kind || next[0].done) { ends.push(k); break; }
          last = next[0]; last.done = true; run.push(last);
          k = key(last.a) === k ? key(last.b) : key(last.a);
        }
      }
      if (long(run) < most && ends.every((k) => at.get(k)!.some((q) => q.kind === other))) for (const q of run) q.kind = other;
    }
  }
}

/** How far off a state's own edge the sea may be for that edge to be its coast, in degrees. The sources draw coasts this roughly. */
const SHORE = 0.24;

/**
 * Where a source's coast lies a little inland of the real one, the state seems
 * to end just before the beach. That edge is no border: nobody else is there,
 * only a strip of sand and then the sea. `side` is 1
 * when the empty side is on the left of a to b, and -1 when it is on the right.
 */
function beach(a: Position, b: Position, side: number, sea: (x: number, y: number) => boolean): boolean {
  const c = Math.max(0.2, Math.cos((a[1] * Math.PI) / 180)), dx = (b[0] - a[0]) * c, dy = b[1] - a[1], d = Math.hypot(dx, dy);
  if (!d) return true;
  const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
  for (let o = SHORE / 4; o <= SHORE; o += SHORE / 4) if (sea(x - ((dy / d) * o * side) / c, y + (dx / d) * o * side)) return true;
  return false;
}

/** Ends that lead nowhere: what is left of an edge once its beaches are gone, if it is no longer than this. */
const CRUMB = 0.3;
function sweep(segs: Seg[]): Seg[] {
  const at = new Map<string, Seg[]>(), gone = new Set<Seg>();
  for (const s of segs) for (const k of [key(s.a), key(s.b)]) { const l = at.get(k); if (l) l.push(s); else at.set(k, [s]); }
  const met = new Set<Seg>();
  for (const first of segs) {
    if (met.has(first)) continue;
    const all = [first];
    met.add(first);
    for (let i = 0; i < all.length; i++) for (const k of [key(all[i].a), key(all[i].b)]) for (const q of at.get(k)!) if (!met.has(q)) { met.add(q); all.push(q); }
    if (all.every((q) => q.lone) && long(all) < CRUMB) for (const q of all) gone.add(q);
  }
  return segs.filter((q) => !gone.has(q));
}

/**
 * The borders of a year with the kind of each. Splinters in `fc` are handed to
 * the state around them on the way. `sea` tells water from land.
 */
export function borders(fc: FeatureCollection, lines: FeatureCollection, sea: (x: number, y: number) => boolean = () => false): { line: Position[]; kind: number }[] {
  splinters(fc);
  const all = shapes(fc);
  // each splinter goes to the first real shape found just outside it
  const whole = all.filter((q) => !q.f);
  for (const q of all) if (q.f) {
    const [w, s, e, n] = q.box, x = (w + e) / 2, y = (s + n) / 2, o = STEP;
    for (const [px, py] of [[e + o, y], [w - o, y], [x, n + o], [x, s - o]]) {
      const by = at(whole, px, py);
      if (by) { q.f.properties!.__group = q.group = by.group; q.name = by.name; break; }
    }
  }
  const segs: Seg[] = [], taken = new Set<string>(), rough: Position[][] = [];
  const both = (a: Position, b: Position) => { const p = key(a), q = key(b); return p < q ? `${p}|${q}` : `${q}|${p}`; };
  for (const f of lines.features) {
    const g = f.geometry as LineString | MultiLineString | null;
    if (!g) continue;
    for (const line of g.type === "LineString" ? [g.coordinates] : g.coordinates) {
      if (line.length < 2) continue;
      if (!Number(f.properties?.D)) { rough.push(line); continue; }
      const [l, r] = sides(near(all, line), line), hide = l && r && l.group === r.group && (l.f || r.f || l.name === r.name); // a splinter belongs to the land around it by now
      for (let i = 0; i + 1 < line.length; i++) {
        taken.add(both(line[i], line[i + 1]));
        if (hide || (!l !== !r && beach(line[i], line[i + 1], l ? -1 : 1, sea))) continue;
        segs.push({ a: line[i], b: line[i + 1], lone: !l || !r, kind: l && r && l.group === r.group ? INNER : Number(f.properties!.D) === 1 ? SHARP : ROUGH });
      }
    }
  }
  const on = along(rough), edges = new Map<string, { a: Position; b: Position; by: Shape[] }>();
  for (const q of all) for (const ring of q.rings) for (let i = 0; i + 1 < ring.length; i++) {
    const a = ring[i], b = ring[i + 1], k = both(a, b);
    if (taken.has(k)) continue;
    const had = edges.get(k);
    if (had) had.by.push(q);
    else edges.set(k, { a, b, by: [q] });
  }
  for (const { a, b, by } of edges.values()) {
    const [p, q] = by;
    // between two states it is a border whatever the file says; alone, only where the file has one
    if (!q) {
      const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
      if (sea(x, y) || !on(x, y)) continue;
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      if (beach(a, b, inside(x - ((b[1] - a[1]) / d) * STEP, y + ((b[0] - a[0]) / d) * STEP, p) ? -1 : 1, sea)) continue;
    }
    if (q && p.group === q.group && (p.name === q.name || p.f || q.f)) continue;
    segs.push({ a, b, lone: !q, kind: q && p.group === q.group ? INNER : ROUGH });
  }
  const kept = sweep(segs);
  calm(kept);
  return kept.map(({ a, b, kind }) => ({ line: [a, b], kind }));
}
