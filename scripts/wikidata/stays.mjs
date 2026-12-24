/**
 * Where people lived and worked, for the years the record gives both ends of.
 *
 *   node scripts/wikidata/stays.mjs
 *
 * A birthplace says nothing about where somebody was forty years later. Only a
 * stay with a first and a last year is kept: a bare "worked in Rome" does not
 * say when. The best known come first, and people
 * with fewer than fifteen Wikipedias are not asked about.
 */
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import path from "node:path";
import { journal, outOfTime, sparql, WORK } from "./lib.mjs";

const LEAST = 15, MANY = 400;
const isId = (q) => /^Q\d+$/.test(q ?? "");
/** "1553-01-01T00:00:00Z" with precision 9 or finer. The query service counts 1 BCE as year 0. */
const year = (t, sure) => { const m = /^(-?\d+)-/.exec(t ?? ""); if (!m || Number(sure) < 9) return null; const y = Number(m[1]); return y > 0 ? y : y - 1; };

const who = [];
for (let i = 0; i < 6; i++) for await (const l of createInterface({ input: createReadStream(path.join(WORK, `read/${i}.jsonl`)) })) {
  if (!l) continue;
  const r = JSON.parse(l), c = r.c;
  if (c && r.f >= LEAST && (c.P31 ?? []).some((s) => s[0] === "Q5")) who.push(r);
}
const log = journal("read/stays"), had = new Set(log.rows.map((r) => r.q));
const want = who.filter((r) => !had.has(r.q)).sort((a, b) => b.f - a.f).map((r) => r.q);
console.log(`${want.length} to ask about, ${had.size} already here`);
const parts = [];
for (let i = 0; i < want.length; i += MANY) parts.push(want.slice(i, i + MANY));
let done = 0;
async function work() {
  for (let part = parts.shift(); part; part = parts.shift()) {
    if (outOfTime()) process.exit(75);
    const of = new Map(part.map((q) => [q, []]));
    // in this order it takes a second; left to choose its own, the service takes over a minute
    const rows = await sparql(`SELECT ?x ?k ?place ?a ?ap ?b ?bp WHERE { hint:Query hint:optimizer "None" .
      VALUES ?x { ${part.map((q) => `wd:${q}`).join(" ")} } VALUES (?p ?k) { (p:P551 "lived") (p:P937 "worked") }
      ?x ?p ?s . ?s ps:P551|ps:P937 ?place ; wikibase:rank ?rank . FILTER(?rank != wikibase:DeprecatedRank)
      ?s pqv:P580 ?av ; pqv:P582 ?bv . ?av wikibase:timeValue ?a ; wikibase:timePrecision ?ap . ?bv wikibase:timeValue ?b ; wikibase:timePrecision ?bp }`);
    for (const [x, k, place, a, ap, b, bp] of rows) {
      const from = year(a, ap), to = year(b, bp);
      if (isId(place) && from !== null && to !== null && from <= to) of.get(x)?.push([place, from, to, k]);
    }
    log.add([...of].map(([q, s]) => ({ q, s })));
    if (++done % 25 === 0) console.log(`  ${done * MANY}`);
  }
}
await work();

// the places themselves: name, position, and whether the middle of it says anything
const all = journal("read/stays").rows, book = journal("read/places"), known = new Set(book.rows.map((r) => r.q));
const places = [...new Set(all.flatMap((r) => r.s.map((s) => s[0])))].filter((q) => !known.has(q));
console.log(`${all.filter((r) => r.s.length).length} people with stays, ${places.length} places to read`);
for (let i = 0; i < places.length; i += MANY) {
  const part = places.slice(i, i + MANY), of = new Map(part.map((q) => [q, { q }]));
  for (const [x, n, xy, seat, area] of await sparql(`SELECT ?x ?n ?xy ?seat ?area WHERE { VALUES ?x { ${part.map((q) => `wd:${q}`).join(" ")} }
      OPTIONAL { ?x rdfs:label ?n . FILTER(LANG(?n) = "en") } OPTIONAL { ?x wdt:P625 ?xy } OPTIONAL { ?x wdt:P36 ?seat }
      OPTIONAL { ?x p:P2046/psn:P2046/wikibase:quantityAmount ?area } }`)) {
    const r = of.get(x), m = /Point\((-?[\d.]+) (-?[\d.]+)\)/.exec(xy ?? "");
    if (!r) continue;
    if (n) r.n = n;
    if (m) r.at = [Number(m[1]), Number(m[2])].map((v) => Math.round(v * 1000) / 1000);
    if (isId(seat)) r.seat = true;
    if (area) r.km2 = Math.max(r.km2 ?? 0, Math.round(Number(area.replace(/^"|".*$/g, "")) / 1e6));
  }
  book.add([...of.values()]);
}
console.log("all read");
