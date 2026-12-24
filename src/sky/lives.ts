import { getJson, keep } from "../data/fetch";
import { loadPack } from "../data/faces";
import { plain } from "../search/spelling";
import { lifeOf } from "../util";
import type { Entity } from "../types";
import { TRY } from "./try";

/** [year, month, day]. A year before 1 is BCE, and there is no year 0. */
export type Day = [number, number, number];
export interface Known {
  id: string; name: string; what: string; field?: string; born: Day; died: Day; lng: number; lat: number; place: string; wp: string;
  /** who made the picture, the licence, and its page on Wikimedia Commons */
  pic: [by: string, licence: string, link: string];
  /** where the face is, in hundredths from the left and the top */
  face?: [number, number];
}
export interface Puzzle { year: number; shown: Known; stranger: Known; event: [name: string, year: number, wp: string]; line: [who: string, age: number, whose: string] }

/** Somebody who can be named as a guess. The years are birth and death, never a reign. */
export interface Life { id: string; name: string; what: string; born: number; died: number; lng: number; lat: number; place: string; about: boolean; face: boolean; field: string; /** never put forward by the app itself, only found by name */ shy: boolean; rank: number; text: string }
type Row = [string, string, string, number, number, number, number, string, 0 | 1, 0 | 1, string, 0 | 1];
export const loadLives = keep(async () => {
  if (TRY) await loadPack().catch(() => {});
  return (await getJson<Row[]>("data/lives.json")).map(([id, name, what, born, died, lng, lat, place, about, face, field, shy], rank): Life =>
    ({ id, name, what, born, died, lng, lat, place, about: !!about, face: !!face, field, shy: !!shy, rank, text: plain(name) }));
});

/** The best known first: the file is already in that order. */
export function suggest(all: Life[], typed: string, not: Set<string>, most = 6): Life[] {
  const words = plain(typed).split(" ").filter(Boolean);
  if (!words.length || words.join("").length < 2) return [];
  const fits = all.filter((p) => { const has = p.text.split(" "); return !not.has(p.id) && words.every((w) => has.some((h) => h.startsWith(w))); });
  return [...fits.filter((p) => p.text === words.join(" ")), ...fits.filter((p) => p.text !== words.join(" "))].slice(0, most);
}

/** Years from a to b, allowing for the missing year 0. */
export const gap = (a: number, b: number) => b - a - (a < 0 && b > 0 ? 1 : 0) + (a > 0 && b < 0 ? 1 : 0);
/** Whole years from one exact day to another. */
export const whole = (a: Day, b: Day) => gap(a[0], b[0]) - (b[1] < a[1] || (b[1] === a[1] && b[2] < a[2]) ? 1 : 0);
export const later = (a: Day, b: Day) => (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) > 0;
export const sharedYears = (a: { born: number; died: number }, b: { born: number; died: number }) => gap(Math.max(a.born, b.born), Math.min(a.died, b.died));

const R = 6371, rad = Math.PI / 180;
export function far(a: { lng: number; lat: number }, b: { lng: number; lat: number }): number {
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** Degrees from north, setting out from a by the shortest way. */
export function heading(a: { lng: number; lat: number }, b: { lng: number; lat: number }): number {
  const d = (b.lng - a.lng) * rad, p = a.lat * rad, q = b.lat * rad;
  return (Math.atan2(Math.sin(d) * Math.cos(q), Math.cos(p) * Math.sin(q) - Math.sin(p) * Math.cos(q) * Math.cos(d)) / rad + 360) % 360;
}
const WINDS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
export const wind = (deg: number) => WINDS[Math.round(deg / 45) % 8];

/** A place named after the person, such as "Birthplace of Ronald Reagan", tells nobody where it is. */
export const whereBorn = (p: { name: string; place: string }) => (p.name.split(" ").some((w) => w.length > 3 && p.place.includes(w)) ? "" : p.place);

export interface Hint { /** years both were alive, or less than none if they missed each other */ shared: number; /** from the guess's birth to the stranger's */ later: number; km: number; turn: number; right: boolean }
export function hint(g: Life, z: Puzzle): Hint {
  const s = z.shown, t = z.stranger;
  return { shared: sharedYears(g, { born: s.born[0], died: s.died[0] }), later: gap(g.born, t.born[0]), km: far(g, t), turn: heading(g, t), right: g.id === t.id };
}

/** How near a guess was, as the moon: it fills as the time and the place get closer. Gives nothing away. */
export function moon(h: Hint): string {
  if (h.right) return "🌕";
  const near = (Math.exp(-Math.abs(h.later) / 60) + Math.exp(-h.km / 2500)) / 2;
  return near > 0.72 ? "🌔" : near > 0.45 ? "🌓" : near > 0.2 ? "🌒" : "🌑";
}

/**
 * Somebody you would never expect alive at the same time: famous, far away, busy
 * with something else, and of another generation.
 */
export function strangest(e: Entity, all: Life[]): { who: Life; year: number } | null {
  const l = lifeOf(e), id = e.id.split("#")[0], own = all.find((p) => p.id === id);
  const at = own ?? e;
  let best: { who: Life; year: number } | null = null, most = -Infinity;
  for (const p of all) {
    if (p.shy || p.id === id || p.about) continue;
    const from = Math.max(l.from, p.born), to = Math.min(l.to, p.died), shared = gap(from, to);
    if (shared < 5 || gap(p.born, p.died) > 100) continue;
    // a year both of them saw from beginning to end
    let year = Math.round((from + to) / 2) || 1;
    if (year <= from) year = from + 1;
    const apart = Math.min(60, Math.abs(gap(p.born, own?.born ?? e.born ?? l.from)));
    const luck = (parseInt(id.slice(1, 8), 10) * 7919 + parseInt(p.id.slice(1), 10) * 104729) % 1000 / 1000;     // so that a whole century is not given the same person
    const score = -Math.log(p.rank + 12) * 3 + Math.min(far(at, p), 9000) / 1000 + (far(at, p) < 1500 ? -3 : 0) + (own && own.field === p.field ? -4 : 0) + apart / 14 + (p.face ? 1.5 : 0) + luck * 3;
    if (score > most) { most = score; best = { who: p, year }; }
  }
  return best;
}
