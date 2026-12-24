import { getJson, keep } from "../data/fetch";

/** Today's countries in rough outline, cut from the last border file by scripts/app/today.py. */
export type Today = { name: string; rings: [number, number][][] }[];
export const loadToday = keep(() => getJson<Today>("data/today.json"));

export function countryAt(t: Today, x: number, y: number): string | null {
  let near: string | null = null, best = 1.5;
  for (const c of t) for (const r of c.rings) {
    let hit = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
      const d = Math.hypot(xi - x, yi - y);
      if (d < best) { best = d; near = c.name; }
    }
    if (hit) return c.name;
  }
  return near; // the outline is rough, so a harbour can fall in the sea
}
