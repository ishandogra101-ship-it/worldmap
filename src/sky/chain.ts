import { gap, sharedYears, type Life } from "./lives";

/** Long enough alive together that they could have met. */
const TOGETHER = 5;
const NOW = new Date().getFullYear();

/**
 * The fewest lives that join two times: each one overlaps the next by at least
 * five years. Of all chains that short, the one with the best-known people in it.
 */
export function chain(all: Life[], you: number, goal: Life): Life[] | null {
  const first = { born: you, died: NOW } as Life;
  const fits = (a: Life, b: Life) => sharedYears(a, b) >= TOGETHER;
  if (fits(first, goal)) return [goal];
  const free = all.filter((p) => !p.shy && p.id !== goal.id && gap(p.born, p.died) <= 100);
  const cost = (p: Life) => Math.log(p.rank + 20) + (p.face ? 0 : 1.6) + (p.about ? 1.2 : 0);
  const from = new Map<string, Life | null>(), price = new Map<string, number>();
  let edge: Life[] = [first], left = free;
  for (let step = 0; step < 120 && edge.length; step++) {
    const next: Life[] = [], rest: Life[] = [];
    // the longest reach back is all that decides who can be reached at all
    for (const p of left) {
      // the cheapest first, so the first one that fits is the one to take
      const via = edge.find((q) => fits(q, p));
      if (!via) { rest.push(p); continue; }
      const least = via === first ? 0 : price.get(via.id)!;
      from.set(p.id, via === first ? null : via);
      price.set(p.id, least + cost(p));
      next.push(p);
    }
    let end: Life | null = null;
    for (const p of next) if (fits(p, goal) && (!end || price.get(p.id)! < price.get(end.id)!)) end = p;
    if (end) {
      const way = [goal];
      for (let p: Life | null = end; p; p = from.get(p.id) ?? null) way.unshift(p);
      return way;
    }
    // going back in time, only those who reach further back than the last step are of any use
    const back = Math.min(...edge.map((p) => p.born));
    edge = next.filter((p) => p.born < back).sort((a, b) => price.get(a.id)! - price.get(b.id)!);
    left = rest;
  }
  return null;
}
