import { getJson } from "../data/fetch";
import { colorForGroup, colorForPeople, loadColours } from "../map/palette";
import { roughDistance } from "../util";

/** Reads the small squares cut by scripts/app/here.py: everyone who held one spot, from 3000 BCE to now. */
interface Square { n: [string, string, string][]; s: [number, number, number, number[][][]][]; t?: [string, string, number, number][] }

export interface Holder {
  name: string;
  /** the state it answered to, if that is another one */
  under?: string;
  from: number;
  to: number;
  color: string;
  wp?: string;
  what: "state" | "people" | "blank";
}

const SIZE = 10;
const square = (folder: string, x: number, y: number) =>
  getJson<Square>(`data/${folder}/${Math.floor(x / SIZE)}_${Math.floor(y / SIZE)}.json`).catch((e) => { if (navigator.onLine === false) throw e; return null; });

function inside(ring: number[], x: number, y: number): boolean {
  let hit = false, px = 0, py = 0;
  const n = ring.length;
  // points are steps from the one before; start from the last point to close the ring
  let lx = 0, ly = 0;
  for (let i = 0; i < n; i += 2) { lx += ring[i]; ly += ring[i + 1]; }
  for (let i = 0; i < n; i += 2) {
    px += ring[i]; py += ring[i + 1];
    if ((py > y) !== (ly > y) && x < ((lx - px) * (y - py)) / (ly - py) + px) hit = !hit;
    lx = px; ly = py;
  }
  return hit;
}
const holds = (rings: number[][][], x: number, y: number) => rings.some((r) => inside(r[0], x, y) && !r.slice(1).some((h) => inside(h, x, y)));

const next = (y: number) => (y === -1 ? 1 : y + 1);

/** A harbour town can fall just off a coast drawn for the whole world. Look for land close by. */
function ashore(sq: Square, x: number, y: number): [number, number] | null {
  const now = sq.s.filter((s) => s[2] >= 2020);
  const any = (l: Square["s"], a: number, b: number) => l.some((s) => holds(s[3], a, b));
  if (any(now, x, y) || any(sq.s, x, y)) return [x, y];
  for (const r of [3, 6, 10, 16, 24, 32]) for (let k = 0; k < 16; k++) {
    const a = x + r * Math.cos((k * Math.PI) / 8), b = y + r * Math.sin((k * Math.PI) / 8);
    if (any(now, a, b)) return [a, b];
  }
  return null;
}

export async function holdersOf(lng: number, lat: number): Promise<Holder[]> {
  const [states, peoples] = await Promise.all([square("here", lng, lat), square("here-peoples", lng, lat), loadColours().catch(() => {})]);
  if (!states && !peoples) return [];
  let x = (lng - Math.floor(lng / SIZE) * SIZE) * 100, y = (lat - Math.floor(lat / SIZE) * SIZE) * 100;
  if (states) {
    const at = ashore(states, x, y);
    if (!at) return [];
    [x, y] = at;
  }
  const read = (sq: Square | null, what: "state" | "people") => (sq?.s ?? []).filter((s) => holds(s[3], x, y)).map((s): Holder => {
    const [name, under, wp] = sq!.n[s[0]];
    return { name, from: s[1], to: s[2], what, wp: wp || undefined, under: what === "state" && under !== name ? under : undefined, color: what === "state" ? colorForGroup(under) : colorForPeople(name) };
  });
  const list = join(read(states, "state"));
  // peoples fill only the years in which no state is on the map
  const free = gaps(list);
  const people = join(read(peoples, "people")).flatMap((p) => free.filter((g) => g[0] <= p.to && g[1] >= p.from).map((g) => ({ ...p, from: Math.max(p.from, g[0]), to: Math.min(p.to, g[1]) })));
  const all = join([...list, ...people]);
  for (const [a, b] of gaps(all)) all.push({ name: "", from: a, to: b, what: "blank", color: "#9f5c2e" });
  return all.sort((a, b) => a.from - b.from);
}

/** One line for each stretch of years, with nobody twice in a row and no two at once. */
function join(list: Holder[]): Holder[] {
  const out: Holder[] = [];
  for (const h of [...list].sort((a, b) => a.from - b.from || b.to - a.to)) {
    const last = out[out.length - 1];
    if (last && last.name === h.name && last.under === h.under && h.from <= next(last.to)) { last.to = Math.max(last.to, h.to); continue; }
    if (last && h.from <= last.to) { if (h.to <= last.to) continue; out.push({ ...h, from: next(last.to) }); continue; }
    out.push({ ...h });
  }
  return out;
}

function gaps(list: Holder[]): [number, number][] {
  const out: [number, number][] = [];
  let at = -3000;
  for (const h of [...list].sort((a, b) => a.from - b.from)) {
    if (h.from > at) out.push([at, h.from === 1 ? -1 : h.from - 1]);
    at = Math.max(at, next(h.to));
  }
  if (at <= 2024) out.push([at, 2024]);
  return out.filter(([a, b]) => b >= a);
}

/** The nearest town of today, to give a clicked spot a name. */
export async function nearestTown(lng: number, lat: number): Promise<{ name: string; km: number } | null> {
  const sq = await square("here", lng, lat);
  let best: { name: string; km: number } | null = null;
  for (const [name, , x, y] of sq?.t ?? []) {
    const km = Math.sqrt(roughDistance({ lng, lat }, { lng: x, lat: y })) * 111;
    if (!best || km < best.km) best = { name, km };
  }
  return best && best.km < 160 ? best : null;
}
