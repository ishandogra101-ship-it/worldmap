import type { Entity, PolitySummary } from "../types";
import type { NameRow } from "../data/entities";
import { MIN_YEAR, MAX_YEAR, formatYear } from "../util";

export type ResultKind = "year" | "ruler" | "figure" | "event" | "city" | "polity" | "action";

export interface SearchResult {
  id: string;
  kind: ResultKind;
  title: string;
  subtitle?: string;
  detail?: string;
  score: number;
  entity?: Entity;
  /** known by name only; the full record is fetched when it is chosen */
  row?: NameRow;
  polity?: PolitySummary;
  year?: number;
  action?: string;
}

/** "1492", "44 bce", "go to 1066", "year 800" */
export function parseYearQuery(q: string): number | null {
  const m = q.match(/(-?\d{1,4})\s*(bce?|ce|ad)?/i);
  if (!m) return null;
  // ignore stray digits inside a longer word query
  if (!/^\s*(go\s*to\s*|year\s*|jump\s*to\s*)?-?\d{1,4}\s*(bce?|ce|ad)?\s*$/i.test(q)) return null;
  let year = parseInt(m[1], 10);
  const suffix = (m[2] || "").toLowerCase();
  if (suffix.startsWith("b")) year = -Math.abs(year);
  if (year < MIN_YEAR || year > MAX_YEAR) return null;
  return year;
}

function scoreMatch(haystack: string, needle: string): number {
  const h = haystack.toLowerCase();
  const n = needle.toLowerCase();
  if (!n) return 0;
  const idx = h.indexOf(n);
  if (idx === -1) return 0;
  let s = 60 - Math.min(idx, 30);
  if (idx === 0) s += 30;                        // prefix
  else if (/\s|-/.test(h[idx - 1])) s += 18;     // word start
  const after = h[idx + n.length];
  // a whole word counts the same wherever it stands: Modi is not Modibo, and Lincoln may be Abraham
  if ((idx === 0 || /\s|-/.test(h[idx - 1])) && (after === undefined || /[\s,'-]/.test(after))) s = 120;
  if (h.length === n.length) s += 12;            // exact
  return s;
}

/** Someone alive, or in office, in the map's last year has no end to show. */
const spanOf = (kind: string, from: number, to: number) =>
  from === to ? formatYear(from) : kind !== "event" && to >= MAX_YEAR ? `${kind === "ruler" ? "from" : "born"} ${formatYear(from)}` : `${formatYear(from)} – ${formatYear(to)}`;

export interface BuildArgs {
  query: string;
  entities: Entity[];
  polities: PolitySummary[];
  rows?: NameRow[];
  limit?: number;
}

export function search({ query, entities, polities, rows = [], limit = 24 }: BuildArgs): SearchResult[] {
  const q = query.trim();
  const out: SearchResult[] = [];

  if (!q) return out;

  // "compare", "compare 1900", "vs 1600"
  const cmp = q.match(/^(?:compare|vs\.?|split)\b\s*(.*)$/i);
  if (cmp) {
    const target = cmp[1].trim() ? parseYearQuery(cmp[1].trim()) : null;
    out.push({
      id: "action:compare",
      kind: "action",
      title: target === null ? "Compare two years" : `Compare with ${formatYear(target)}`,
      subtitle: "Split the map and drag the seam",
      score: 2000,
      action: "compare",
      year: target ?? undefined,
    });
  }

  const y = parseYearQuery(q);
  if (y !== null) {
    out.push({
      id: `year:${y}`,
      kind: "year",
      title: formatYear(y),
      subtitle: "Move the map to this year",
      score: 1000,
      year: y,
    });
  }

  for (const e of entities) {
    let s = scoreMatch(e.name, q);
    if (!s && e.category) s = scoreMatch(e.category, q) * 0.5;
    if (!s) continue;
    // prominence nudges ties, so famous names surface first
    s += e.prominence * 0.6;
    const span =
      e.kind === "city" ? `${formatYear(e.startYear)} – ${formatYear(e.endYear)}` : spanOf(e.kind, e.startYear, e.endYear);
    out.push({
      id: `e:${e.id}`,
      kind: e.kind,
      title: e.name,
      subtitle: e.category,
      detail: span,
      score: s,
      entity: e,
    });
  }

  const have = new Set(out.map((r) => r.id));
  for (const row of rows) {
    const [name, k, from, to, prominence, id] = row;
    if (have.has(`e:${id}`)) continue;
    const kind = k === "r" ? "ruler" : k === "f" ? "figure" : "event";
    out.push({
      id: `e:${id}`, kind, title: name, detail: spanOf(kind, from, to),
      score: (scoreMatch(name, q) || 30) + prominence * 0.6, row,
    });
  }

  const seen = new Set<string>();
  for (const p of polities) {
    if (seen.has(p.group)) continue;
    const s = scoreMatch(p.name, q);
    if (!s) continue;
    seen.add(p.group);
    out.push({
      id: `p:${p.group}`,
      kind: "polity",
      title: p.name,
      subtitle: p.tier === 0 ? "Large realm" : p.tier === 1 ? "Regional realm" : "Small realm",
      detail: "In the current snapshot",
      score: s + (p.tier === 0 ? 24 : p.tier === 1 ? 10 : 0),
      polity: p,
    });
  }

  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

export const GROUP_LABEL: Record<ResultKind, string> = {
  year: "Time",
  ruler: "Rulers",
  figure: "Figures",
  event: "Events",
  city: "Cities",
  polity: "Realms",
  action: "Actions",
};
