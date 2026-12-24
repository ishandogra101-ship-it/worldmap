import { getJson, keep } from "../data/fetch";
import { store, setYear, MAX_YEAR, MIN_YEAR } from "../app/store";

/** The years in which a state appears, goes, or gains or loses land. Counted by scripts/app/search.mjs. */
let years: number[] = [];
export const loadChanges = keep(async () => { years = await getJson<number[]>("data/changes.json"); });

/** Go to the next year in which the map really changes, or the one before. */
export function stepToChange(dir: 1 | -1): void {
  const { year } = store.get();
  store.set({ playing: false });
  if (!years.length) { void loadChanges().catch(() => {}); setYear(year + dir); return; }
  const to = dir > 0 ? years.find((y) => y > year) : years.filter((y) => y < year).pop();
  setYear(to ?? (dir > 0 ? MAX_YEAR : MIN_YEAR));
}

export function stepOneYear(dir: 1 | -1): void {
  store.set({ playing: false });
  setYear(store.get().year + dir);
}
