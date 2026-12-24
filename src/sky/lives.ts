import { getJson, keep } from "../data/fetch";
import { plain } from "../search/spelling";
import { loadPack } from "../data/faces";
import { TRY } from "./try";
import first from "./first.json";

/** [year, month, day]. A year before 1 is BCE, and there is no year 0. */
type Day = [number, number, number];
interface Known { id: string; name: string; what: string; field?: string; born: Day; died: Day; lng: number; lat: number; place: string; wp: string; seat: [number, number, string] | null }
export interface Puzzle { year: number; shown: Known; stranger: Known; event: [name: string, year: number, wp: string]; line: [who: string, age: number, whose: string] }
export const PUZZLE = first as unknown as Puzzle;

/** Somebody who can be named as a guess. The years are birth and death, never a reign. */
export interface Life { id: string; name: string; what: string; born: number; died: number; lng: number; lat: number; place: string; about: boolean; face: boolean; text: string }
type Row = [string, string, string, number, number, number, number, string, 0 | 1, 0 | 1];
export const loadLives = keep(async () => ((TRY ? await loadPack() : 0), await getJson<Row[]>("data/lives.json")).map(([id, name, what, born, died, lng, lat, place, about, face]): Life =>
  ({ id, name, what, born, died, lng, lat, place, about: !!about, face: !!face, text: plain(name) })));

/** The best known first: the file is already in that order. */
export function suggest(all: Life[], typed: string, not: Set<string>, most = 6): Life[] {
  const words = plain(typed).split(" ").filter(Boolean);
  if (!words.length || words.join("").length < 2) return [];
  const fits = all.filter((p) => { const has = p.text.split(" "); return !not.has(p.id) && words.every((w) => has.some((h) => h.startsWith(w))); });
  return [...fits.filter((p) => p.text === words.join(" ")), ...fits.filter((p) => p.text !== words.join(" "))].slice(0, most);
}

/** Years from a to b, allowing for the missing year 0. */
export const gap = (a: number, b: number) => b - a - (a < 0 && b > 0 ? 1 : 0) + (a > 0 && b < 0 ? 1 : 0);

const R = 6371, rad = Math.PI / 180;
export function far(a: { lng: number; lat: number }, b: { lng: number; lat: number }): number {
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
/** Degrees from north, setting out from a by the shortest way. */
export function heading(a: { lng: number; lat: number }, b: { lng: number; lat: number }): number {
  const d = (b.lng - a.lng) * rad, p = a.lat * rad, q = b.lat * rad;
  return (Math.atan2(Math.sin(d) * Math.cos(q), Math.cos(p) * Math.sin(q) - Math.sin(p) * Math.cos(q) * Math.cos(d)) / rad + 360) % 360;
}
const WINDS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
export const wind = (deg: number) => WINDS[Math.round(deg / 45) % 8];

export interface Hint { /** years both were alive, or less than none if they missed each other */ shared: number; /** from the guess's birth to the stranger's */ later: number; km: number; turn: number; right: boolean }
export function hint(g: Life, z: Puzzle): Hint {
  const s = z.shown, t = z.stranger;
  return {
    shared: gap(Math.max(g.born, s.born[0]), Math.min(g.died, s.died[0])),
    later: gap(g.born, t.born[0]), km: far(g, t), turn: heading(g, t), right: g.id === t.id,
  };
}

/** How near a guess was, as the moon: it fills as the time and the place get closer. Gives nothing away. */
export function moon(h: Hint): string {
  if (h.right) return "🌕";
  const near = (Math.exp(-Math.abs(h.later) / 60) + Math.exp(-h.km / 2500)) / 2;
  return near > 0.72 ? "🌔" : near > 0.45 ? "🌓" : near > 0.2 ? "🌒" : "🌑";
}
