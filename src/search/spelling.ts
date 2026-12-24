import { getJson, keep } from "../data/fetch";

export const plain = (s: string) =>
  s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Words out of well-known names, best known first, each with how well known it is. */
const vocabulary = keep(async () => {
  const { w, n } = await getJson<{ w: string; n: number[] }>("data/search/words.json");
  const words = w.split(" ");
  return { words, weight: new Map(words.map((x, i) => [x, n[i]])) };
});
export const loadWords = () => void vocabulary().catch(() => {});

/** How many letters are wrong, missing, extra or swapped; gives up above `most`. */
export function wrongLetters(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let older: number[] = [], row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    let least = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, older[j - 2] + 1);
      next.push(d);
      if (d < least) least = d;
    }
    if (least > most) return most + 1;
    older = row; row = next;
  }
  return row[b.length];
}

const WELL_KNOWN = 70;
/** The same words with the misspelt ones put right, or null if nothing looks misspelt. */
export async function bestSpelling(words: string[]): Promise<string[] | null> {
  if (!words.some((w) => w.length >= 4 && !/\d/.test(w))) return null;
  const v = await vocabulary().catch(() => null);
  if (!v) return null;
  let changed = false;
  const out = words.map((w) => {
    if (w.length < 4 || /\d/.test(w) || v.weight.has(w)) return w;
    if (v.words.some((x) => x.startsWith(w) && v.weight.get(x)! >= WELL_KNOWN)) return w; // still typing
    const most = w.length <= 5 ? 1 : 2;
    let best = w, score = 40;
    for (const x of v.words) {
      const weight = v.weight.get(x)!;
      if (weight <= score) break; // the list is in order, so nothing better follows
      const d = wrongLetters(w, x, most);
      if (d > most) continue;
      const s = weight - d * 14 - (x[0] === w[0] ? 0 : 12);
      if (s > score) { score = s; best = x; }
    }
    if (best !== w) changed = true;
    return best;
  });
  return changed ? out : null;
}
