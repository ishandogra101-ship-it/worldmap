/**
 * Finds the id of everything the atlas may show. Nobody is named here: only
 * kinds of thing are, and Wikidata says what belongs to each.
 *
 *   node scripts/wikidata/find.mjs births|deaths|rulers|events
 *
 * Each part keeps what it has done in .cache/wikidata/found/, and goes on from there.
 */
import { journal, outOfTime, sparql, TooBig } from "./lib.mjs";

const part = process.argv[2];
const log = journal(`found/${part}`);
const done = new Set(log.rows.filter((r) => r.done).map((r) => r.done));
let n = 0;
const keep = (key, rows) => { log.add([...rows, { done: key }]); done.add(key); n += rows.length; };
const checkTime = () => { if (outOfTime()) { console.log("out of time, the next run goes on from here"); process.exit(75); } };

/** The share of a list a query can carry, halved until Wikidata can answer it. */
async function halving(key, list, ask) {
  if (done.has(key)) return;
  checkTime();
  try { keep(key, await ask(list)); } catch (e) {
    if (!(e instanceof TooBig)) throw e;
    if (list.length === 1) { console.log(`  too big even alone, left out: ${key}`); log.add([{ failed: key }]); return; }
    const m = list.length >> 1;
    await halving(key + "a", list.slice(0, m), ask);
    await halving(key + "b", list.slice(m), ask);
    keep(key, []);
  }
}

const iso = (day) => {
  const d = new Date(day * 86400000), y = d.getUTCFullYear();
  return `${y < 0 ? "-" : ""}${String(Math.abs(y)).padStart(4, "0")}-${d.toISOString().slice(-19, -14)}T00:00:00Z`;
};
const dayOf = (y) => { const d = new Date(0); d.setUTCFullYear(y, 0, 1); return Math.round(d / 86400000); };

/** People by date, in stretches short enough to answer. Five links or more; the exact count of Wikipedias comes later. */
async function sweep(props, edges) {
  const run = async (prop, a, b) => {
    const key = `${prop} ${iso(a)} ${iso(b)}`;
    if (done.has(key)) return;
    checkTime();
    try {
      const rows = await sparql(`SELECT DISTINCT ?x ?s WHERE { hint:Query hint:optimizer "None" .
        ?x wdt:${prop} ?d . hint:Prior hint:rangeSafe true .
        FILTER(?d >= "${iso(a)}"^^xsd:dateTime && ?d < "${iso(b)}"^^xsd:dateTime)
        ?x wikibase:sitelinks ?s . FILTER(?s >= 5) ?x wdt:P31 wd:Q5 . }`);
      keep(key, rows.map(([q]) => ({ q })));
      console.log(`${key}: ${rows.length}`);
    } catch (e) {
      if (!(e instanceof TooBig)) throw e;
      if (b - a < 2) { console.log(`  a single day is too big, left out: ${key}`); log.add([{ failed: key }]); return; }
      const m = (a + b) >> 1;
      await run(prop, a, m); await run(prop, m, b); keep(key, []);
    }
  };
  for (const prop of props) for (let i = 0; i + 1 < edges.length; i++) await run(prop, edges[i], edges[i + 1]);
}
/** Finer steps where more people are recorded. */
function edges(last) {
  const out = [dayOf(-5000), dayOf(0), dayOf(800)];
  let y = 800;
  while (y < last) { const step = y < 1400 ? 100 : y < 1600 ? 25 : y < 1700 ? 10 : y < 1800 ? 5 : y < 1850 ? 2 : 1; y += step; out.push(dayOf(y)); }
  if (last < 1900) return out;
  return out.flatMap((d, i) => (d >= dayOf(1900) && i + 1 < out.length ? [d, (d + out[i + 1]) >> 1] : [d]));
}

/** Every kind below a kind, checked by name so that a mistyped id cannot slip through. */
async function kinds(roots) {
  const all = new Map();
  const named = new Map((await sparql(`SELECT ?r ?l WHERE { VALUES ?r { ${Object.keys(roots).map((r) => `wd:${r}`).join(" ")} } ?r rdfs:label ?l FILTER(LANG(?l) = "en") }`)));
  for (const [r, name] of Object.entries(roots)) {
    if (named.get(r) !== name) throw new Error(`${r} is "${named.get(r)}", not "${name}"`);
    for (const [k] of await sparql(`SELECT DISTINCT ?k WHERE { ?k wdt:P279* wd:${r} }`)) if (/^Q\d+$/.test(k)) all.set(k, [...(all.get(k) ?? []), r]);
    console.log(`${name}: ${all.size} kinds so far`);
  }
  return all;
}
const batches = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
const values = (list) => list.map((q) => `wd:${q}`).join(" ");

if (part === "births") {
  await sweep(["P569"], edges(2026));
  // people some historians doubt ever lived, such as Mahavira, are filed under a kind of their own
  await halving("disputed", ["Q21070568"], async (l) => (await sparql(`SELECT DISTINCT ?x WHERE { ?x p:P31/ps:P31 wd:${l[0]} ; wikibase:sitelinks ?s . FILTER(?s >= 5) }`)).map(([q]) => ({ q })));
}
if (part === "deaths") await sweep(["P1317", "P570"], edges(2027));

if (part === "rulers") {
  const state = [...(await kinds({ Q116: "monarch", Q48352: "head of state", Q2285706: "head of government", Q1097498: "ruler" })).keys()];
  // head of government takes in 58,000 kinds of mayor, who ran towns and not states
  const town = new Set((await kinds({ Q30185: "mayor" })).keys());
  const offices = state.filter((k) => !town.has(k)).sort();
  log.add([{ offices }]);
  // a state also names the office of its ruler, which finds offices filed under no kind of ruler
  const own = await sparql("SELECT DISTINCT ?o WHERE { ?s wdt:P1906 ?o }");
  const every = [...new Set([...offices, ...own.map(([o]) => o).filter((o) => !town.has(o))])].filter((q) => /^Q\d+$/.test(q)).sort();
  console.log(`${every.length} offices`);
  for (const [i, b] of batches(every, 40).entries()) {
    await halving(`office ${b[0]} ${b.length}`, b, async (list) => (await sparql(`SELECT DISTINCT ?x WHERE { VALUES ?o { ${values(list)} } ?st ps:P39 ?o ; pq:P580 ?a . ?x p:P39 ?st . }`)).map(([q]) => ({ q })));
    if (i % 25 === 0) console.log(`  ${i * 40}/${every.length}, ${n} holders`);
  }
  // and a state lists its own heads, with their dates, on its own record
  for (const [p, what] of [["P35", "head of state"], ["P6", "head of government"]]) {
    await halving(`listed ${p}`, [p], async () => (await sparql(`SELECT ?s ?x ?a ?b WHERE { ?s p:${p} ?st . ?st ps:${p} ?x ; pq:P580 ?a . OPTIONAL { ?st pq:P582 ?b } ?s wdt:P31/wdt:P279* wd:Q7275 . }`)).filter(([, x]) => /^Q\d+$/.test(x)).map(([s, x, a, b]) => ({ q: x, headOf: s, from: a, to: b || undefined, what })));
  }
}

if (part === "events") {
  const all = await kinds({
    Q198: "war", Q350604: "armed conflict", Q178561: "battle", Q188055: "siege", Q831663: "military campaign", Q645883: "military operation",
    Q131569: "treaty", Q10931: "revolution", Q124734: "rebellion", Q45382: "coup d'état", Q3199915: "massacre", Q41397: "genocide",
    Q3839081: "disaster", Q8065: "natural disaster", Q168247: "famine", Q44512: "epidemic", Q7944: "earthquake", Q7692360: "volcanic eruption",
    Q2401485: "expedition", Q752783: "human spaceflight", Q3882219: "assassination", Q13418847: "historical event",
    Q465299: "archaeological culture", Q15661340: "ancient city", Q2974842: "lost city",
  });
  const list = [...all.keys()].sort();
  for (const [i, b] of batches(list, 40).entries()) {
    await halving(`any kind ${b[0]} ${b.length}`, b, async (l) => (await sparql(`SELECT ?x ?k WHERE { VALUES ?k { ${values(l)} } ?x p:P31 ?st . ?st ps:P31 ?k ; wikibase:rank ?r . FILTER(?r != wikibase:DeprecatedRank) }`)).filter(([q]) => /^Q\d+$/.test(q)).map(([q, k]) => ({ q, roots: all.get(k) })));
    if (i % 25 === 0) console.log(`  ${i * 40}/${list.length}, ${n} found`);
  }
  // turning points of other kinds are only taken when 5 Wikipedias or more write about them
  const more = await kinds({ Q518554: "partition", Q18603729: "dissolution of an administrative territorial entity", Q273120: "protest", Q381072: "crisis", Q900406: "reform" });
  for (const b of batches([...more.keys()].sort(), 40)) {
    await halving(`turning point ${b[0]} ${b.length}`, b, async (l) => (await sparql(`SELECT DISTINCT ?x ?k WHERE { VALUES ?k { ${values(l)} } ?x p:P31 ?st . ?st ps:P31 ?k ; wikibase:rank ?r . FILTER(?r != wikibase:DeprecatedRank) ?x wikibase:sitelinks ?s . FILTER(?s >= 5) }`)).filter(([q]) => /^Q\d+$/.test(q)).map(([q, k]) => ({ q, roots: more.get(k) })));
  }
  // things that were discovered somewhere on a known date; the floor keeps out hundreds of thousands of asteroids
  await halving("discoveries", ["x"], async () => (await sparql("SELECT DISTINCT ?x WHERE { ?x wdt:P189 ?where ; wdt:P575 ?when ; wikibase:sitelinks ?s . FILTER(?s >= 5) }")).map(([q]) => ({ q, roots: ["P575"] })));
}
console.log(`${part}: ${n} new rows, all done`);
