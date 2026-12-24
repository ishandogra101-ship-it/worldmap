/** What kind of office each office is, three steps up. Writes facts/office-kinds.json. */
import { createReadStream, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import path from "node:path";
import { ROOT, sparql } from "./lib.mjs";

const lines = async function* (f) { for await (const l of createInterface({ input: createReadStream(path.join(ROOT, ".cache/wikidata", f)) })) { try { yield JSON.parse(l); } catch { /* a cut-off last line */ } } };
const want = new Set();
for await (const r of lines("found/rulers.jsonl")) for (const o of r.offices ?? []) want.add(o);
for await (const r of lines("read/linked.jsonl")) for (const p of ["P1906", "P1313"]) for (const s of r.c?.[p] ?? []) want.add(s[0]);
const up = {};
let next = [...want].filter((q) => /^Q\d+$/.test(q));
for (let step = 0; step < 4 && next.length; step++) {
  const found = new Set();
  for (let i = 0; i < next.length; i += 300) {
    for (const q of next.slice(i, i + 300)) up[q] ??= [];
    for (const [a, b] of await sparql(`SELECT ?a ?b { VALUES ?a { ${next.slice(i, i + 300).map((q) => `wd:${q}`).join(" ")} } ?a wdt:P279 ?b }`)) {
      if (!up[a] || !/^Q\d+$/.test(b)) continue;
      up[a].push(b); found.add(b);
    }
  }
  next = [...found].filter((q) => !(q in up));
  console.log(`step ${step + 1}: ${Object.keys(up).length} offices, ${next.length} kinds to follow`);
}
writeFileSync(path.join(ROOT, "facts/office-kinds.json"), JSON.stringify(Object.fromEntries(Object.entries(up).sort().map(([k, v]) => [k, v.sort()]))) + "\n");
