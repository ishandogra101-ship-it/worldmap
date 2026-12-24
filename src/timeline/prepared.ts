import { MAX_YEAR, MIN_YEAR } from "../util";

/**
 * The years whose maps are prepared (scripts/app/years.py), and with them the
 * scale of the dial: the step from each to the next takes the same room, so
 * the centuries we know more about are given more of it.
 */
export const PREPARED: number[] = (() => {
  const out: number[] = [], add = (from: number, to: number, by: number) => { for (let y = from; y < to; y += by) out.push(y || 1); };
  add(-3000, -1000, 100); add(-1000, 1000, 50); add(1000, 1800, 25); add(1800, 2020, 10);
  return [...out, MAX_YEAR];
})();
export const LAST = PREPARED.length - 1;

/** The place of a year on the dial, such as 12.4: two fifths of the way from the twelfth prepared year to the next. */
export function placeOf(year: number): number {
  const y = Math.max(MIN_YEAR, Math.min(MAX_YEAR, year));
  let i = 0;
  while (i < LAST - 1 && PREPARED[i + 1] <= y) i++;
  return i + (y - PREPARED[i]) / (PREPARED[i + 1] - PREPARED[i]);
}

/** The year at a place on the dial. There is no year 0. */
export function yearOf(place: number): number {
  const i = Math.max(0, Math.min(LAST - 1, Math.floor(place)));
  return Math.round(PREPARED[i] + (PREPARED[i + 1] - PREPARED[i]) * (place - i)) || 1;
}
