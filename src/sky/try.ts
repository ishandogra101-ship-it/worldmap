/** A cut-down copy that is handed out to be tried. It carries the maps of a few years only. */
export const TRY = import.meta.env.VITE_TRY === "sky";
const YEARS: number[] = String(import.meta.env.VITE_TRY_YEARS ?? "").split(",").filter(Boolean).map(Number);
/** how many rounds the copy carries */
export const TRY_ROUNDS = 7;
/** the nearest year it has a map for */
export const tryYear = (y: number) => YEARS.reduce((a, b) => (Math.abs(b - y) < Math.abs(a - y) ? b : a), YEARS[0] ?? y);
