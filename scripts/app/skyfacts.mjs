/**
 * What Same Sky needs to know about people beyond their dates: what they did, their
 * country, and a free picture. Asked of Wikidata for everybody in public/data/lives.json.
 * Writes .cache/sky/facts.json.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { ROOT, sparql } from "../wikidata/lib.mjs";
const DIR = `${ROOT}/.cache/sky`;
mkdirSync(DIR, { recursive: true });
const ids = JSON.parse(readFileSync(`${ROOT}/public/data/lives.json`)).map((r) => r[0]);
const ASK = {
  did: (v) => `SELECT ?q ?x ?l WHERE { VALUES ?q { ${v} } ?q wdt:P106 ?x . ?x rdfs:label ?l FILTER(lang(?l)="en") }`,
  of: (v) => `SELECT ?q ?x ?l WHERE { VALUES ?q { ${v} } ?q wdt:P27 ?x . ?x rdfs:label ?l FILTER(lang(?l)="en") }`,
  pic: (v) => `SELECT ?q ?x WHERE { VALUES ?q { ${v} } ?q wdt:P18 ?x }`,
  crime: (v) => `SELECT ?q ?x ?l WHERE { VALUES ?q { ${v} } ?q wdt:P1399 ?x . ?x rdfs:label ?l FILTER(lang(?l)="en") }`,
};
/** ids asked before; a later run asks only for the new ones */
const file = `${DIR}/facts.json`, got = existsSync(file) ? JSON.parse(readFileSync(file)) : {};
for (const [k, ask] of Object.entries(ASK)) {
  const out = (got[k] ??= {}), todo = ids.filter((q) => !(got.asked ?? []).includes(q));
  for (let i = 0; i < todo.length; i += 400) {
    const rows = await sparql(ask(todo.slice(i, i + 400).map((q) => `wd:${q}`).join(" ")));
    for (const r of rows) { const [q, x, l] = Array.isArray(r) ? r : [r.q, r.x, r.l]; (out[q] ??= []).push(l ?? x); }
  }
  console.log(k, Object.keys(out).length);
}
got.asked = ids;
writeFileSync(file, JSON.stringify(got));
