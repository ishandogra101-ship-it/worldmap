import type { Entity } from "../types";
import { getJson } from "./fetch";
import { loadFaces } from "./faces";

/**
 * People and events, fetched as they are needed.
 *
 * The best known of every period come first, in one small file each. The rest is
 * split by period, and within a period by area, so a phone never downloads the
 * hundreds of thousands of records it is not looking at.
 */
export interface Period { from: number; to: number; cells: [number, number, number, number][] }
export interface View { west: number; south: number; east: number; north: number; zoom: number }

/** Below this zoom the best known of the period fill the screen on their own. */
const AREA_ZOOM = 3.4;
const MAX_AREAS = 9;
const KEEP = 40; // files held in memory

/** Set when a file did not come, so the app can say so instead of showing an empty year. */
let failed = false;
export function lostSome(): boolean { const f = failed; failed = false; return f; }

async function json<T>(path: string, none: T): Promise<T> {
  try {
    return await getJson<T>(path);
  } catch {
    failed = true;
    return none;
  }
}

/** The period files leave out what is the same for most records; publish.py's pack() says what. */
type Packed = Omit<Entity, "kind" | "wp"> & { kind?: Entity["kind"]; wp?: string | 0 };
function unpack(e: Packed): Entity {
  const kind = e.kind ?? "figure";
  return { ...e, kind, wp: e.wp === 0 ? undefined : e.wp ?? e.name, placeRole: e.placeRole ?? (kind === "figure" ? "born" : undefined) };
}

/** A bare id is enough to point at the Wikidata page it came from. */
function ready(e: Entity): Entity {
  const m = /^(.+?),\s+\d+(?:st|nd|rd|th)\s+(?:Duke|Earl|Baron|Marquess|Viscount|Count|Baronet)\b/.exec(e.name);
  const q = /^Q\d+/.exec(e.id);
  return { ...e, name: m ? m[1] : e.name, source: e.source ?? (q ? `https://www.wikidata.org/wiki/${q[0]}` : undefined) };
}

let first: Entity[] = [];
const files = new Map<string, Promise<Entity[]>>();
const held = new Map<string, Entity[]>();

export async function loadEntities(): Promise<Entity[]> {
  const [, ...got] = await Promise.all([
    loadFaces().catch(() => {}), // a portrait is then only less well cropped
    ...["data/people.json", "data/events.json", "data/cities.json"].map((p) => json<Entity[]>(p, [])),
  ]);
  first = got.flat().map(ready);
  return merged();
}

function merged(): Entity[] {
  const byId = new Map<string, Entity>();
  for (const e of first) byId.set(e.id, e);
  for (const list of held.values()) for (const e of list) if (!byId.has(e.id)) byId.set(e.id, e);
  return [...byId.values()];
}

let index: Promise<Period[]> | null = null;
export const periods = () => (index ??= json<Period[]>("data/time/index.json", []).then((l) => { if (!l.length) index = null; return l; }));

function file(key: string): Promise<Entity[]> {
  let p = files.get(key);
  if (!p) {
    p = json<Packed[] | null>(`data/time/${key}.json`, null).then((l) => {
      if (!l) files.delete(key); // a lost connection: ask again next time
      return (l ?? []).map((e) => ready(unpack(e)));
    });
    files.set(key, p);
  }
  return p;
}

/**
 * Everything for these years and this view. Resolves to the new full list, or
 * to null when nothing had to be fetched.
 */
export async function loadFor(years: number[], view: View | null): Promise<Entity[] | null> {
  const all = await periods();
  const want: string[] = [];
  for (const y of years) {
    const n = all.findIndex((p) => p.from <= y && y <= p.to);
    if (n < 0) continue;
    want.push(`${n}`);
    if (!view || view.zoom < AREA_ZOOM) continue;
    const cx = (view.west + view.east) / 2, cy = (view.south + view.north) / 2;
    all[n].cells
      .map(([x0, y0, x1, y1], i) => ({ i, hit: x0 < view.east && x1 > view.west && y0 < view.north && y1 > view.south, d: Math.hypot((x0 + x1) / 2 - cx, (y0 + y1) / 2 - cy) }))
      .filter((c) => c.hit)
      .sort((a, b) => a.d - b.d)
      .slice(0, MAX_AREAS)
      .forEach((c) => want.push(`${n}-${c.i + 1}`));
  }
  const fresh = [...new Set(want)].filter((k) => !held.has(k));
  if (!fresh.length) return null;
  const got = await Promise.all(fresh.map(file));
  fresh.forEach((k, i) => { if (files.has(k)) held.set(k, got[i]); });
  for (const k of held.keys()) {
    if (held.size <= KEEP) break;
    if (!want.includes(k)) { held.delete(k); files.delete(k); }
  }
  return merged();
}

const FEW = 4;
/**
 * The people and events of one year in one piece of the world, whatever the
 * globe has loaded so far: the best known of the period, and everybody else too
 * if the piece is small enough for that to be a few files. The same page then
 * says the same however it was opened.
 */
export async function inBox(year: number, [west, south, east, north]: [number, number, number, number]): Promise<Entity[]> {
  const all = await periods(), n = all.findIndex((p) => p.from <= year && year <= p.to);
  if (n < 0) return [];
  const near = all[n].cells.flatMap(([x0, y0, x1, y1], i) => (x0 < east && x1 > west && y0 < north && y1 > south ? [`${n}-${i + 1}`] : []));
  const lists = await Promise.all([`${n}`, ...(near.length <= FEW ? near : [])].map(file)), byId = new Map<string, Entity>();
  for (const e of [...first, ...lists.flat()]) if (!byId.has(e.id)) byId.set(e.id, e);
  return [...byId.values()];
}

/** How many people and events there are in all, counted when they were published. */
export interface Cover { total: number; since1800: number; grid: [number, number, number][]; first: number; people: number[] }
let cover: Promise<Cover | null> | null = null;
export const loadCover = () => (cover ??= json<Cover | null>("data/time/cover.json", null));
export const peopleIn = (c: Cover, year: number) => c.people[(year > 0 ? year - 1 : year) - c.first] ?? 0;

/** A line of the name index: enough to list somebody, and where to find the whole record. */
export type NameRow = [name: string, kind: "r" | "f" | "e", from: number, to: number, prominence: number, id: string, period: number, cell: number];

const plain = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const shards = new Map<string, Promise<NameRow[]>>();

/** Everybody whose name has every word typed, best known first. Whole words have their own places in the list. */
export async function findNames(query: string, limit = 30): Promise<NameRow[]> {
  const words = plain(query).split(" ").filter(Boolean);
  const lead = words.filter((w) => w.length >= 2).sort((a, b) => b.length - a.length)[0];
  if (!lead) return [];
  const key = lead.slice(0, 3);
  let p = shards.get(key);
  if (!p) { p = getJson<NameRow[]>(`data/names/${key}.json`).catch(() => []); shards.set(key, p); void p.then((l) => { if (!l.length) shards.delete(key); }); }
  const whole: NameRow[] = [], begun: NameRow[] = [];
  for (const row of await p) {
    const has = plain(row[0]).split(" ");
    if (words.every((w) => has.includes(w))) whole.push(row);
    else if (begun.length < limit && words.every((w) => has.some((h) => h.startsWith(w)))) begun.push(row);
    if (whole.length >= limit) break;
  }
  return [...whole, ...begun];
}

export async function entityOf(row: NameRow): Promise<Entity | null> {
  const list = await file(row[7] ? `${row[6]}-${row[7]}` : `${row[6]}`);
  return list.find((e) => e.id === row[5]) ?? null;
}
