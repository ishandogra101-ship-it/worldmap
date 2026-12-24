/** Days since the first puzzle, by the reader's own calendar, so that a new one comes at midnight. */
export function today(d = new Date()): number {
  return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(2026, 11, 1)) / 86_400_000);
}
