/** Round 1 is for 25 December 2026. A new one comes at midnight by the reader's own clock. */
const FIRST = Date.UTC(2026, 11, 25);
export const ROUNDS = 365;
export const dayNo = (d = new Date()) => Math.max(1, Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - FIRST) / 86_400_000) + 1);
/** After a year the list starts again, half a year after anybody in it was last seen. */
export const fileNo = (no: number) => ((no - 1) % ROUNDS) + 1;

/** What a finished round came to: guesses it took, or 0, and the stars left. */
export interface Done { guesses: number; stars: number }
/** Rounds won one day after the other, up to today. Today does not count against you until it is over. */
export function streak(days: Record<number, Done>, today = dayNo()): number {
  let n = 0;
  for (let d = days[today] ? today : today - 1; days[d]?.guesses; d--) n++;
  return n;
}
