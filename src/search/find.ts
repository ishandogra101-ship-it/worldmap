import type { Entity } from "../types";
import { findNames, type NameRow } from "../data/entities";
import { getJson, keep } from "../data/fetch";
import { MIN_YEAR, MAX_YEAR, formatYear } from "../util";
import { bestSpelling, plain } from "./spelling";

export interface State { name: string; from: number; to: number; /** the year it held the most land */ peak: number; km2: number; also: string[] }
export interface Town { name: string; region: string; lat: number; lng: number; people: number }
export type ResultKind = "year" | "action" | "state" | "place" | "ruler" | "figure" | "event";

export interface SearchResult {
  id: string;
  kind: ResultKind;
  title: string;
  subtitle?: string;
  detail?: string;
  score: number;
  year?: number;
  action?: "compare";
  state?: State;
  town?: Town;
  entity?: Entity;
  /** known by name only; the full record is fetched when it is chosen */
  row?: NameRow;
}
export interface Found { results: SearchResult[]; /** what was searched for instead, if the spelling was helped */ instead?: string }

/** "1492", "44 bce", "go to 1066", "year 800" */
export function parseYear(q: string): number | null {
  const m = /^\s*(?:go\s*to\s*|year\s*|jump\s*to\s*)?(-?\d{1,4})\s*(bce?|ce|ad)?\s*$/i.exec(q);
  if (!m) return null;
  const n = parseInt(m[1], 10), year = m[2]?.toLowerCase().startsWith("b") ? -Math.abs(n) : n;
  return year < MIN_YEAR || year > MAX_YEAR || year === 0 ? null : year;
}

// ---- the files behind it, each fetched the first time it is needed ----

const states = keep(async () =>
  (await getJson<[string, number, number, number, number, string[]?][]>("data/search/states.json"))
    .map(([name, from, to, peak, km2, also]): State => ({ name, from, to, peak, km2, also: also ?? [] })));
type KnownRow = [...NameRow, string];
const known = keep(async () => (await getJson<KnownRow[]>("data/search/known.json")).map((r) => ({ row: r.slice(0, 8) as NameRow, text: plain(`${r[0]} ${r[8]}`).split(" ") })));
const regions = keep(() => getJson<Record<string, string>>("data/search/regions.json"));
type TownRow = [string, string, number, number, number, string?];
const townFiles = new Map<string, Promise<TownRow[]>>();
function townFile(key: string): Promise<TownRow[]> {
  let p = townFiles.get(key);
  if (!p) { p = getJson<TownRow[]>(`data/search/towns/${key}.json`); p.catch(() => townFiles.delete(key)); townFiles.set(key, p); }
  return p.catch(() => []);
}
/** Called when the search box opens, so the first answer is quick. */
export const warmUp = () => { for (const f of [states, regions]) void f().catch(() => {}); };

// ---- how well a name fits ----

const enum Fit { none = 0, begun = 1, words = 2, whole = 3 }
/** Every word typed must be in the name; a word half typed may be the beginning of one. */
function fit(name: string, words: string[]): Fit {
  const p = plain(name), has = p.split(" ");
  if (p === words.join(" ")) return Fit.whole;
  let all = Fit.words;
  for (const w of words) {
    if (has.includes(w)) continue;
    if (!has.some((h) => h.startsWith(w))) return Fit.none;
    all = Fit.begun;
  }
  return all;
}

const span = (from: number, to: number) => (from === to ? formatYear(from) : to >= MAX_YEAR ? `since ${formatYear(from)}` : `${formatYear(from)} to ${formatYear(to)}`);
/** Someone alive, or in office, in the map's last year has no end to show. */
function years(kind: string, from: number, to: number): string {
  if (kind === "figure" && from !== to && to >= MAX_YEAR) return `born ${formatYear(from)}`;
  return kind === "event" && from !== to ? `${formatYear(from)} to ${formatYear(to)}` : span(from, to);
}

async function findStates(words: string[]): Promise<SearchResult[]> {
  const out: SearchResult[] = [], q = words.join(" ");
  for (const s of await states().catch(() => [])) {
    // "India" is what people call the Republic of India; "in" is only its code
    const called = s.also.find((a) => a.length > 3) ?? s.name;
    let f = Math.max(fit(s.name, words), fit(called, words));
    if (s.also.some((a) => a.length <= 3 && a.toLowerCase() === q)) f = Fit.whole;
    if (!f) continue;
    const size = Math.log10(Math.max(s.km2, 10)) * 6, now = s.to >= MAX_YEAR ? 14 : 0;
    out.push({
      id: `s:${s.name}`, kind: "state", title: called, subtitle: called === s.name ? undefined : s.name, detail: span(s.from, s.to), state: s,
      score: f === Fit.whole ? 600 + size + now : f === Fit.words ? 112 + size + now : 82 + size + now,
    });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 6);
}

async function findTowns(words: string[], cities: Entity[]): Promise<SearchResult[]> {
  const lead = [...words].sort((a, b) => b.length - a.length)[0];
  if (!lead || lead.length < 2) return [];
  const names = await regions().catch((): Record<string, string> => ({}));
  const two = lead.slice(0, 2), key = lead.length > 2 && ` ${names.split} `.includes(` ${two} `) ? lead.slice(0, 3) : two;
  const out: SearchResult[] = [];
  let big = 0;
  /** found only by another name, as Mumbai is by "Bombay" */
  const byOther = new Set<string>();
  for (const c of cities) {
    const f = Math.max(fit(c.name, words), ...(c.other?.split(",").map((o) => fit(o, words)) ?? []));
    if (f) out.push({ id: `e:${c.id}`, kind: "place", title: c.name, subtitle: c.category, detail: "city", entity: c, score: (f === Fit.whole ? 420 : f === Fit.words ? 100 : 85) + c.prominence * 0.5 });
  }
  for (const [name, code, lat, lng, people, also] of await townFile(key)) {
    let f = fit(name, words);
    const other = f ? undefined : also?.split("|").find((a) => fit(a, words) >= Fit.begun);
    if (other) f = fit(other, words);
    if (!f) continue;
    // the same city may already be there with its population through the ages
    if (cities.some((c) => Math.abs(c.lat - lat) < 0.4 && Math.abs(c.lng - lng) < 0.4 && fit(c.name, plain(name).split(" ")))) continue;
    const region = [names[code], names[code.slice(0, 2)]].filter((r, i, l) => r && l.indexOf(r) === i && r !== name).join(", ");
    if (other) byOther.add(`t:${name}${lat}${lng}`);
    // a village that shares a famous name must not push that name down the list
    const place = f === Fit.whole && people >= 20_000 && big < 3 ? (big++, 400) : f === Fit.whole ? 62 : f === Fit.words ? 50 : 42;
    out.push({ id: `t:${name}${lat}${lng}`, kind: "place", title: name, subtitle: other ? `${region} (${other})` : region, score: place + Math.log10(people + 10) * 9, town: { name, region, lat, lng, people } });
  }
  const list = out.sort((a, b) => b.score - a.score);
  // some cities are in the list of cities twice, for different years
  const once = list.filter((r, i) => r.town || list.findIndex((x) => x.title === r.title && x.subtitle === r.subtitle) === i);
  // another name is a help when nothing carries the name itself
  const own = once.some((r) => r.score >= 400 && !byOther.has(r.id));
  return once.filter((r) => !own || !byOther.has(r.id)).slice(0, 6);
}

const KIND = { r: "ruler", f: "figure", e: "event" } as const;
function fromRow(row: NameRow, score: number, subtitle?: string): SearchResult {
  const [title, k, from, to, , id] = row;
  return { id: `e:${id}`, kind: KIND[k], title, subtitle, detail: years(KIND[k], from, to), score, row };
}
/** Fame counts for more than the last letters: "shakespear" means Shakespeare, though others are spelt that way. */
const renown = (f: Fit, prominence: number) => [0, 58, 88, 100][f] + prominence;
const FAMOUS = 75;

async function findPeople(q: string, words: string[], loaded: Entity[]): Promise<SearchResult[]> {
  const out = new Map<string, SearchResult>();
  for (const e of loaded) {
    if (e.kind === "city") continue;
    const f = fit(e.name, words);
    if (f) out.set(`e:${e.id}`, { id: `e:${e.id}`, kind: e.kind, title: e.name, subtitle: e.category, detail: years(e.kind, e.startYear, e.endYear), score: renown(f, e.prominence), entity: e });
  }
  for (const row of await findNames(q)) if (!out.has(`e:${row[5]}`)) out.set(`e:${row[5]}`, fromRow(row, renown(fit(row[0], words), row[4])));
  return [...out.values()];
}

/** What people call a thing is often only in its description: "moon landing" is Apollo 11. */
async function findByDescription(words: string[]): Promise<SearchResult[]> {
  const ask = words.filter((w) => w.length > 2 && !["the", "and", "for", "who", "was", "first"].includes(w));
  if (!ask.length) return [];
  const out: SearchResult[] = [];
  for (const { row, text } of await known().catch(() => [])) {
    if (ask.every((w) => text.some((t) => t === w || (w.length > 4 && (t.startsWith(w) || w === `${t}s`))))) out.push(fromRow(row, 40 + row[4]));
    if (out.length >= 60) break;
  }
  return out;
}

const ROMAN = ["", "i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv", "xv", "xvi", "xvii", "xviii"];
/** "ww2" and "Louis 14" are how people type World War II and Louis XIV. */
function otherWriting(words: string[]): string[] | null {
  const said = words.flatMap((w) => { const m = /^ww(1|2|i|ii)$/.exec(w); return m ? ["world", "war", m[1]] : [w]; });
  const out = said.map((w, i) => (i > 0 && ROMAN[+w] ? ROMAN[+w] : w));
  return out.join(" ") === words.join(" ") ? null : out;
}

async function lookUp(words: string[], loaded: Entity[]): Promise<SearchResult[]> {
  const q = words.join(" ");
  const [a, b, c] = await Promise.all([findStates(words), findTowns(words, loaded.filter((e) => e.kind === "city")), findPeople(q, words, loaded)]);
  // six towns called Columbus must not stand between the reader and the man himself
  const famous = c.some((r) => (r.row?.[4] ?? r.entity?.prominence ?? 0) >= FAMOUS && fit(r.title, words) >= Fit.words);
  const all = [...a, ...(famous ? b.slice(0, 2) : b), ...c];
  if (q.length >= 4 && all.filter((r) => r.score >= 150).length < 4) {
    const have = new Set(all.map((r) => r.id));
    for (const r of await findByDescription(words)) if (!have.has(r.id)) all.push(r);
  }
  return all;
}

const LIMIT = 24;
export async function find(query: string, loaded: Entity[]): Promise<Found> {
  const out: SearchResult[] = [];
  const cmp = /^(?:compare|vs\.?|split)\b\s*(.*)$/i.exec(query.trim());
  if (cmp) {
    const y = parseYear(cmp[1]);
    out.push({ id: "compare", kind: "action", title: y === null ? "Compare two years" : `Compare with ${formatYear(y)}`, subtitle: "Two years side by side", score: 2000, action: "compare", year: y ?? undefined });
  }
  const y = parseYear(query);
  if (y !== null) out.push({ id: "year", kind: "year", title: formatYear(y), subtitle: "Go to this year", score: 1000, year: y });

  const words = plain(query).split(" ").filter(Boolean);
  if (!words.length) return { results: out };
  let got = await lookUp(words, loaded), instead: string | undefined;
  const written = otherWriting(words);
  if (written) got = [...got, ...(await lookUp(written, loaded)).map((r) => ({ ...r, score: r.score + 15 }))];

  // a word nobody well known has, but which is close to one that somebody does
  const better = written || y !== null ? null : await bestSpelling(words);
  if (better) {
    const helped = await lookUp(better, loaded);
    if (helped.length) { instead = better.join(" "); got = [...helped.map((r) => ({ ...r, score: r.score + 200 })), ...got]; }
  }
  const seen = new Set<string>();
  const list = [...out, ...got.sort((a, b) => b.score - a.score)].filter((r) => !seen.has(r.id) && seen.add(r.id)).slice(0, LIMIT);
  // kinds stay together, in the order in which each first appears
  const kinds = [...new Set(list.map((r) => r.kind))];
  return { results: kinds.flatMap((k) => list.filter((r) => r.kind === k)), instead };
}

export const GROUP_LABEL: Record<ResultKind, string> = {
  year: "Time", action: "Actions", state: "Countries and states", place: "Towns and cities", ruler: "Rulers", figure: "People", event: "Events",
};

/** Towns only, for "What was here?". */
export async function townsLike(query: string, loaded: Entity[]): Promise<{ id: string; title: string; subtitle?: string; lng: number; lat: number }[]> {
  const words = plain(query).split(" ").filter(Boolean);
  if (!words.length) return [];
  const list = await findTowns(words, loaded.filter((e) => e.kind === "city"));
  return list.flatMap((r) => { const at = r.town ?? r.entity; return at ? [{ id: r.id, title: r.title, subtitle: r.town ? r.subtitle : undefined, lng: at.lng, lat: at.lat }] : []; });
}
