/**
 * Reads the whole record of everything find.mjs found.
 *
 *   node scripts/wikidata/read.mjs 0/6       one sixth of the list
 *   node scripts/wikidata/read.mjs linked    the offices, states, capitals and places those records name
 *
 * Records already read are not asked for again.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { createReadStream } from "node:fs";
import path from "node:path";
import { journal, outOfTime, records, ROOT, sparql, WORK } from "./lib.mjs";
import { slim } from "./slim.mjs";

const arg = process.argv[2];
const isId = (q) => typeof q === "string" && /^Q\d+$/.test(q);

async function readAll(log, ids, keep = (r) => r) {
  const have = new Set(log.rows.map((r) => r.q));
  const want = ids.filter((q) => !have.has(q));
  console.log(`${want.length} to read, ${ids.length - want.length} already here`);
  for (let i = 0; i < want.length; i += 50) {
    if (outOfTime()) { console.log("out of time, the next run goes on from here"); process.exit(75); }
    const part = want.slice(i, i + 50), got = await records(part);
    const rows = got.filter((e) => e.claims).map((e) => keep(slim(e)));
    // a merged or deleted id comes back under another name or not at all; note it so it is not asked for again
    const seen = new Set(rows.map((r) => r.q));
    for (const e of got) for (const q of [e.redirects?.from, e.missing !== undefined ? e.id : undefined]) if (isId(q) && !seen.has(q)) rows.push({ q, to: e.claims ? e.id : null });
    log.add(rows); log.rows.push(...rows.map((r) => ({ q: r.q })));
    if (i % 5000 === 0) console.log(`  ${i}/${want.length}`);
  }
}
const found = (name) => { const f = path.join(WORK, `found/${name}.jsonl`); return existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((r) => isId(r.q)) : []; };

if (arg !== "linked") {
  const [i, n] = arg.split("/").map(Number);
  const rulers = new Set(found("rulers").map((r) => r.q)), events = new Set(found("events").map((r) => r.q));
  const all = new Set([...rulers, ...events, ...["births", "deaths"].flatMap((f) => found(f).map((r) => r.q))]);
  if (all.size < 100000) throw new Error(`only ${all.size} ids were found, so the search did not finish`);
  const mine = [...all].filter((q) => Number(q.slice(1)) % n === i).sort();
  await readAll(journal(`read/${i}`), mine, (r) => (r.f >= 5 || rulers.has(r.q) || events.has(r.q) ? r : { q: r.q, few: r.f }));
} else {
  const log = journal("read/linked");
  const known = new Map(log.rows.map((r) => [r.q, r]));
  const next = new Set();
  const want = (list) => { for (const v of list) if (isId(v) && !known.has(v)) next.add(v); };
  const of = (r, ...ps) => ps.flatMap((p) => (r.c?.[p] ?? []).map((s) => s[0]));
  for (const r of found("rulers")) want([r.headOf]);
  // every state the map draws, so that a ruler's state can be compared with it
  for (const ids of Object.values(JSON.parse(readFileSync(path.join(ROOT, "facts/state-ids.json"), "utf8")))) want(ids);
  // the country each ruler belonged to, for offices such as "monarch" that name no state
  const cit = journal("read/citizen"), has = new Set(cit.rows.map((r) => r.q));
  const who = [...new Set(found("rulers").map((r) => r.q))].filter((q) => !has.has(q));
  for (let i = 0; i < who.length; i += 400) {
    if (outOfTime()) { console.log("out of time, the next run goes on from here"); process.exit(75); }
    const part = who.slice(i, i + 400), of = new Map(part.map((q) => [q, []]));
    for (const [x, s] of await sparql(`SELECT ?x ?s WHERE { VALUES ?x { ${part.map((q) => `wd:${q}`).join(" ")} } ?x wdt:P27 ?s }`)) if (isId(s)) of.get(x)?.push(s);
    const rows = [...of].map(([q, c]) => ({ q, c }));
    cit.add(rows); cit.rows.push(...rows);
  }
  for (const r of cit.rows) want(r.c);
  for (const f of readdirSync(path.join(WORK, "read")).filter((x) => /^\d+\.jsonl$/.test(x))) {
    for await (const line of createInterface({ input: createReadStream(path.join(WORK, "read", f)) })) {
      if (!line) continue;
      const r = JSON.parse(line);
      want(of(r, "P19", "P20", "P276", "P189", "P1427"));
      if (r.c?.P39) { want(of(r, "P39")); want(r.c.P39.flatMap((s) => ["P1001", "P642", "P17"].flatMap((k) => s[3]?.[k] ?? []))); }
      if (!r.c?.P569 && !r.c?.P570 && !r.c?.P625) want([...of(r, "P17", "P131", "P361"), ...(r.c?.P619 ?? []).flatMap((s) => s[3]?.P448 ?? [])]);
    }
  }
  // an office leads to its state, a state to its capital, its predecessors and what it was part of
  const up = ["P1001", "P17", "P36", "P361", "P1365", "P1366", "P460"];
  const leads = (r) => r.c?.P1001 || r.c?.P36 || r.c?.P1906 || r.c?.P571;
  for (const r of log.rows) { if (leads(r)) want(of(r, ...up)); if (r.c && !r.c.P625) want(of(r, "P276", "P131")); }     // where a stopped run had got to
  for (let round = 1; round <= 3 && next.size; round++) {
    const ids = [...next].sort(); next.clear();
    console.log(`round ${round}`);
    const fresh = [];
    await readAll({ rows: [], add: (rows) => { log.add(rows); for (const r of rows) { known.set(r.q, r); fresh.push(r); } } }, ids);
    for (const r of fresh) if (r.c && !r.c.P625) want(of(r, "P276", "P131"));     // a house with no position: the town it is in
    for (const r of fresh) if (leads(r) || (r.c?.P17 && round === 1)) want(of(r, ...up));
  }
  // whose portrait is not shown: Muhammad and his family, two steps out along the family links
  const fam = journal("read/family");
  if (!fam.rows.length) {
    const link = "wdt:P22|wdt:P25|wdt:P26|wdt:P40|wdt:P3373|wdt:P1038|^wdt:P22|^wdt:P25|^wdt:P26|^wdt:P40|^wdt:P3373|^wdt:P1038";
    fam.add((await sparql(`SELECT DISTINCT ?x WHERE { { BIND(wd:Q9458 AS ?x) } UNION { wd:Q9458 (${link}) ?x } UNION { wd:Q9458 (${link})/(${link}) ?x } }`)).filter(([q]) => isId(q)).map(([q]) => ({ q })));
  }
}
console.log("all read");
