import { roughDistance } from "../util";
import type { Entity } from "../types";

/** Degrees between two places, counted no further than a third of the way round. */
const apart = (a: Entity, b: Entity) => (a.wide || b.wide ? 12 : Math.min(60, Math.sqrt(roughDistance(a, b))));

/** Fame, less for being far off. Used to put any list of related things in order. */
export const worth = (o: Entity, e: Entity) => o.prominence - apart(o, e) * 0.9 + (o.kind === e.kind && o.category && o.category === e.category ? 10 : 0);

/**
 * What to read after this: for a ruler the one who came next in the same state,
 * and otherwise the best-known thing that happened soon after and not far away.
 */
export function nextAfter(e: Entity, all: Entity[], year: number, related: (a: string, b: string) => boolean): Entity | null {
  if (e.kind === "city") return null;
  if (e.kind === "ruler" && e.category && !e.ongoing) {
    const heir = all.filter((o) => o.kind === "ruler" && o.id !== e.id && o.category && related(e.category!, o.category) && Math.abs(o.startYear - e.endYear) <= 2 && o.startYear > e.startYear)
      .sort((a, b) => b.prominence - a.prominence)[0];
    if (heir) return heir;
  }
  const from = e.kind === "event" ? Math.max(e.startYear, Math.min(e.endYear, year)) : Math.max(year, e.startYear);
  let best: Entity | null = null, most = 22;
  for (const o of all) {
    if (o.kind !== "event" || o.id === e.id || o.startYear <= from || o.startYear > from + 90 || o.approx || o.vague) continue;
    const w = worth(o, e) - (o.startYear - from) * 1.1;
    if (w > most) { best = o; most = w; }
  }
  return best;
}
