/** What this browser remembers: favourites, places opened, rounds of Same Sky. Nothing leaves the device. */
import { useEffect, useReducer } from "react";
import type { Selection } from "../types";
import { store, type Clue } from "./store";
import type { Done } from "../sky/day";
import { loadToday, countryAt } from "../here/today";

export interface Saved { link: string; name: string; year: number; note: string }
interface Mem {
  saved: Saved[];
  /** countries of today whose ground has been opened */
  seen: string[];
  /** Same Sky: round -> how it went */
  sky: Record<number, Done>;
  /** the round being played, in case the page is closed half way */
  now?: { no: number; guesses: string[]; clues: Clue[] };
  /** the year the reader was born, if they typed it */
  birth?: number;
  /** stories read to the end */
  told?: string[];
  /** has dragged the year, so the hint under it can go */
  travelled?: boolean;
  sound: boolean;
}

const KEY = "once-upon-earth";
const none: Mem = { saved: [], seen: [], sky: {}, sound: false };
let mem: Mem = none;
try { mem = { ...none, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { /* private window: remember until it closes */ }

const ears = new Set<() => void>();
export const recall = () => mem;
export function remember(patch: Partial<Mem>): void {
  mem = { ...mem, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch { /* full or refused */ }
  ears.forEach((f) => f());
}
export const watchMem = (f: () => void) => { ears.add(f); return () => { ears.delete(f); }; };
export function useMem(): Mem {
  const [, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { ears.add(again); return () => { ears.delete(again); }; }, []);
  return mem;
}

export function toggleSaved(s: Saved): void {
  const has = mem.saved.some((x) => x.name === s.name);
  remember({ saved: has ? mem.saved.filter((x) => x.name !== s.name) : [s, ...mem.saved].slice(0, 300) });
}

/** Counts a country as visited when something on its ground is opened. */
export function watchSeen(): () => void {
  let last: Selection | null = null, spot = "";
  const visit = (lng: number, lat: number) => void loadToday().then((t) => {
    const c = countryAt(t, lng, lat);
    if (c && !mem.seen.includes(c)) remember({ seen: [...mem.seen, c] });
  }).catch(() => {});
  return store.subscribe(() => {
    const { selection: s, here } = store.get();
    if (s !== last) {
      last = s;
      if (s?.kind === "entity" && !s.entity.wide) visit(s.entity.lng, s.entity.lat);
      else if (s?.kind === "polity" || s?.kind === "place") visit(s.lng, s.lat);
      else if (s?.kind === "people") visit(s.people.lng, s.people.lat);
    }
    const at = here ? `${here.lng},${here.lat}` : "";
    if (at !== spot) { spot = at; if (here) visit(here.lng, here.lat); }
  });
}
