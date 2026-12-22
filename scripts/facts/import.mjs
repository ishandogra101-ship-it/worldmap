/**
 * Fetch people and events from Wikidata into facts/imported/.
 *
 *   node scripts/facts/import.mjs            (needs www.wikidata.org)
 *
 * Asks for whole records by id, 50 at a time, instead of running queries that
 * time out halfway. Everything it writes has been through extract.mjs, which
 * returns nothing rather than a guess. What is refused, and why, is reported.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as x from "./extract.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => JSON.parse(readFileSync(path.join(ROOT, p), "utf8"));
const API = "https://www.wikidata.org/w/api.php";
const UA = "worldmap-history-atlas/1.0 (https://github.com/ishandogra101-ship-it/worldmap)";
const THIS_YEAR = new Date().getUTCFullYear();
/** Appears in at least this many Wikipedias. The must-have list ignores it. */
const FLOOR = Number(process.env.FLOOR ?? 30);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/**
 * How long one request may keep being told "try later" before the run fails.
 * Wikidata refuses work while a server of its own is behind (maxlag), and that
 * can last minutes. Waiting is what it asks for; the answer is never skipped.
 */
const PATIENCE = 15 * 60 * 1000;
async function get(params) {
  const url = `${API}?${new URLSearchParams({ format: "json", formatversion: "1", maxlag: "5", ...params })}`;
  const began = Date.now();
  for (let i = 0; ; i++) {
    let why, busy = true, after = 0;
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA } });
      const j = r.ok ? await r.json() : null;
      if (j && !j.error) return j;
      why = j?.error?.info ?? `HTTP ${r.status}`;
      busy = j ? j.error.code === "maxlag" : r.status === 429 || r.status >= 500;
      after = Number(r.headers.get("retry-after")) || 0;
    } catch (e) { why = e.message; }
    // Busy servers get the full wait. Any other refusal is not going to change.
    if (busy ? Date.now() - began >= PATIENCE : i >= 6) throw new Error(why);
    const wait = Math.max(after, Math.min(2 ** i, 60));
    if (wait >= 30) console.log(`  waiting ${wait}s: ${why}`);
    await sleep(wait * 1000);
  }
}
/** Whole records run to hundreds of kilobytes; keep only what is used. */
const KEEP = ["P569", "P570", "P39", "P19", "P31", "P279", "P585", "P580", "P582", "P619", "P625", "P36", "P1001", "P276"];
const slim = (e) => ({
  id: e.id, labels: e.labels, descriptions: e.descriptions, sitelinks: e.sitelinks && Object.fromEntries(Object.entries(e.sitelinks).map(([k, v]) => [k, k === "enwiki" ? { title: v.title } : 1])),
  claims: Object.fromEntries(KEEP.filter((k) => e.claims[k]).map((k) => [k, e.claims[k]])),
});
const cache = new Map();
async function entities(keys, by = "ids") {
  const want = by === "ids" ? [...new Set(keys)].filter((k) => k && !cache.has(k)) : keys;
  const got = [];
  for (let i = 0; i < want.length; i += 50) {
    const j = await get({
      action: "wbgetentities", props: "claims|labels|descriptions|sitelinks", languages: "en|mul",
      ...(by === "ids" ? { ids: want.slice(i, i + 50).join("|") } : { sites: "enwiki", titles: want.slice(i, i + 50).join("|") }),
    });
    for (const e of Object.values(j.entities)) if (e.claims) { const k = slim(e); cache.set(e.id, k); got.push(k); }
    if (i % 5000 === 0) console.log(`  ${by}: ${i}/${want.length}`);
    await sleep(80);
  }
  return got;
}

/** Offices that mean ruling: monarch, head of state, head of government. */
const ROOTS = new Set(["Q116", "Q48352", "Q2285706"]);
const ruling = new Map();
async function learnOffices(ids) {
  let layer = [...new Set(ids)];
  const parents = new Map();
  for (let depth = 0; depth < 6 && layer.length; depth++) {
    await entities(layer);
    const up = new Set();
    for (const id of layer) {
      const e = cache.get(id); if (!e) continue;
      const ps = ["P279", "P31"].flatMap((p) => x.best(e.claims, p).map((s) => x.idOf(s.mainsnak))).filter(Boolean);
      parents.set(id, ps);
      for (const p of ps) if (!parents.has(p) && !ROOTS.has(p)) up.add(p);
    }
    layer = [...up];
  }
  const test = (id, seen = new Set()) => ROOTS.has(id) || (!seen.has(id) && (seen.add(id), (parents.get(id) ?? []).some((p) => test(p, seen))));
  for (const id of new Set(ids)) {
    const name = x.label(cache.get(id) ?? {}) ?? "";
    ruling.set(id, !/elect\b|emerit|governor|pretender|vice|deputy|spouse|consort|regent/i.test(name) && test(id));
  }
}

const must = read("facts/must-have.json");
const seeds = ["rulers", "figures", "events"].map((n) => read(`staging/${n}.json`).filter((e) => /^Q\d+$/.test(e.id)).map((e) => e.id));
const refused = {};
const no = (why) => { refused[why] = (refused[why] ?? 0) + 1; };

console.log("must-have records");
const mustPeople = await entities(must.people, "titles");
const mustEvents = await entities(must.events, "titles");
console.log("everything the old import knew about");
await entities([...seeds[0], ...seeds[1], ...seeds[2]]);
const chosen = (ids, extra) => [...new Set([...extra.map((e) => e.id), ...ids])].map((i) => cache.get(i)).filter(Boolean)
  .filter((e) => x.fame(e) >= FLOOR || extra.includes(e));
const people = chosen([...seeds[0], ...seeds[1]], mustPeople).filter((e) => x.best(e.claims, "P31").some((s) => x.idOf(s.mainsnak) === "Q5") || mustPeople.includes(e));
const events = chosen(seeds[2], mustEvents);

console.log(`offices held by ${people.length} people`);
await learnOffices(people.flatMap((e) => (e.claims.P39 ?? []).map((s) => x.idOf(s.mainsnak))).filter(Boolean));
const held = new Map(people.map((e) => [e.id, x.terms(e, (o) => ruling.get(o), THIS_YEAR)]));
const realmOf = (t) => t.realm ?? (() => { const s = x.best(cache.get(t.office)?.claims, "P1001"); return s.length === 1 ? x.idOf(s[0].mainsnak) : undefined; })();
await entities([...held.values()].flat().map(realmOf).filter(Boolean));
await entities([...held.values()].flat().map((t) => x.capitalIn(cache.get(realmOf(t)) ?? {}, t.from)).filter(Boolean));
await entities(people.map((e) => x.idOf(x.best(e.claims, "P19")[0]?.mainsnak)).filter(Boolean));

const outPeople = [];
for (const e of people) {
  const name = x.label(e), wp = x.article(e);
  if (!name || !wp) { no("no English name or article"); continue; }
  const base = { q: e.id, name, about: x.about(e), wp, fame: x.fame(e) };
  const lived = x.life(e, THIS_YEAR);
  const reigns = [];
  // One person can hold a dozen crowns at once. Keep the best-known office of
  // each stretch of years rather than whichever came first.
  for (const t of held.get(e.id).sort((a, b) => x.fame(cache.get(b.office)) - x.fame(cache.get(a.office)))) {
    const end = t.to ?? 9999;
    if (reigns.some((r) => t.from < (r.to ?? 9999) && end > r.from) || reigns.some((r) => r.from === t.from)) continue;
    const realm = cache.get(realmOf(t));
    const cap = realm && cache.get(x.capitalIn(realm, t.from));
    const at = cap && x.coord(cap);
    if (!at) { no("term with no known capital that year"); continue; }
    reigns.push({ from: t.from, to: t.to, current: t.current, office: x.label(cache.get(t.office)), realm: x.label(realm), realmQ: realm.id, place: x.label(cap), at });
  }
  reigns.sort((a, b) => a.from - b.from);
  const bp = cache.get(x.idOf(x.best(e.claims, "P19")[0]?.mainsnak));
  const born = bp && x.coord(bp) ? { place: x.label(bp), at: x.coord(bp) } : undefined;
  if (!reigns.length && !lived) { no("no dates the sources agree on"); continue; }
  if (!reigns.length && !born) { no("no birthplace on record"); continue; }
  outPeople.push({ ...base, life: lived ?? undefined, reigns: reigns.length ? reigns : undefined, born });
}
const outEvents = [];
await entities(events.map((e) => x.idOf(x.best(e.claims, "P276")[0]?.mainsnak)).filter(Boolean));
for (const e of events) {
  const name = x.label(e), wp = x.article(e), w = x.when(e);
  if (!name || !wp) { no("event: no English name or article"); continue; }
  if (!w) { no("event: no agreed date"); continue; }
  const loc = cache.get(x.idOf(x.best(e.claims, "P276")[0]?.mainsnak));
  const at = x.coord(e) ?? (loc && x.coord(loc));
  if (!at) { no("event: no location"); continue; }
  outEvents.push({ q: e.id, name, about: x.about(e), wp, fame: x.fame(e), ...w, at });
}
mkdirSync(path.join(ROOT, "facts/imported"), { recursive: true });
writeFileSync(path.join(ROOT, "facts/imported/people.json"), JSON.stringify(outPeople));
writeFileSync(path.join(ROOT, "facts/imported/events.json"), JSON.stringify(outEvents));
console.log(`\nkept ${outPeople.length} people, ${outEvents.length} events. Refused:`);
for (const [w, n] of Object.entries(refused).sort((a, b) => b[1] - a[1])) console.log(`  ${n}  ${w}`);
const gone = [...must.people.filter((t) => !outPeople.some((p) => p.wp === t)), ...must.events.filter((t) => !outEvents.some((p) => p.wp === t))];
if (gone.length) console.log(`\nmust-have titles that did not make it (${gone.length}): ${gone.join("; ")}`);
