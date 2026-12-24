/**
 * check.mjs tests the two files a visitor loads first. This tests every other
 * person and event too, by the same rules, and that search leads to each one.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DATA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public/data");
const read = (p) => JSON.parse(readFileSync(path.join(DATA, p), "utf8"));
if (!existsSync(path.join(DATA, "time/index.json"))) { console.log("the full list of people and events has not been made yet"); process.exit(1); }
const LAST = 2024, bad = [];
const fail = (msg) => bad.push(msg);
const all = new Map(), at = new Map();
const index = read("time/index.json");
for (const f of readdirSync(path.join(DATA, "time"))) {
  const m = /^(\d+)(?:-(\d+))?\.json$/.exec(f);
  if (!m) continue;
  const p = index[+m[1]], box = m[2] ? p.cells[+m[2] - 1] : null, here = new Set();
  for (const packed of read(`time/${f}`)) {
    const e = { kind: "figure", ...packed };     // the period files leave that out
    if (here.has(e.id)) fail(`${e.name} (${e.id}) appears twice in one file`); here.add(e.id);
    if (e.startYear > p.to || e.endYear < p.from) fail(`${e.name} (${e.id}) is filed under the wrong years`);
    if (box && !(e.lng >= box[0] && e.lng <= box[2] && e.lat >= box[1] && e.lat <= box[3])) fail(`${e.name} (${e.id}) is filed under the wrong area`);
    const old = all.get(e.id);
    if (old && JSON.stringify(old) !== JSON.stringify(e)) fail(`${e.name} (${e.id}) differs between files`);
    all.set(e.id, e);
    at.set(`${e.id}|${m[1]}|${m[2] ?? 0}`, 1);
  }
}
for (const f of ["people.json", "events.json"]) for (const e of read(f)) if (!all.has(e.id)) fail(`${e.name} (${e.id}) is in ${f} but in no period`);
const lives = {}, reigning = new Map();
let figures = 0;
for (const e of all.values()) {
  const who = `${e.name} (${e.id})`, span = e.endYear - e.startYear;
  if (!Number.isInteger(e.startYear) || !Number.isInteger(e.endYear)) { fail(`${who} has no year`); continue; }
  if (e.startYear === 0 || e.endYear === 0) fail(`${who} uses year 0`);
  if (e.startYear > LAST || e.endYear > LAST) fail(`${who} runs past ${LAST}`);
  if (span < 0) fail(`${who} ends before it starts`);
  if (e.kind === "figure" && !e.vague && (span > 115 || (span < 8 && !e.ongoing))) fail(`${who} lives ${span} years`);
  if (e.kind === "ruler" && span > 75) fail(`${who} rules ${span} years`);
  // birth and death: only for those shown by a reign, since for everybody else they are the start and end years
  if (e.kind !== "ruler" && ["born", "died", "living", "lifeApprox", "lifeVague"].some((k) => k in e)) fail(`${who} has a second set of life dates`);
  if (e.kind === "ruler") {
    const { born: b, died: d } = e, base = e.id.split("#")[0], life = JSON.stringify([b, d, e.living, e.lifeApprox, e.lifeVague]);
    for (const y of [b, d]) if (y !== undefined && (!Number.isInteger(y) || y === 0 || y > LAST)) fail(`${who} has a bad birth or death year`);
    if (b !== undefined && d !== undefined && (d < b || d - b > (e.lifeVague ? 300 : 115))) fail(`${who} lives ${d - b} years`);
    if (e.living && (d !== undefined || b === undefined || LAST - b > 100)) fail(`${who} cannot be alive`);
    if (b !== undefined && b > e.endYear || d !== undefined && d < e.startYear) fail(`${who} rules outside their own life`);
    if (reigning.has(base) && reigning.get(base) !== life) fail(`${who} has two different lives`);
    reigning.set(base, life);
  }
  if (e.wide ? e.lng !== undefined || e.kind !== "event" : !Number.isFinite(e.lng) || Math.abs(e.lng) > 180 || !Number.isFinite(e.lat) || Math.abs(e.lat) > 90) fail(`${who} has no proper place`);
  if (e.sure && !(e.sure.length === 0 || e.sure.length === 2 && e.startYear <= e.sure[0] && e.sure[0] <= e.sure[1] && e.sure[1] <= e.endYear)) fail(`${who} is sure of years outside their own dates`);
  if ((e.vague || e.approx) && e.kind !== "event" && !e.sure && e.endYear < LAST) fail(`${who} has vague dates and does not say which years are certain`);
  for (const [from, to, place, how, lng, lat] of e.stays ?? []) if (!(e.startYear <= from && from <= to && to <= e.endYear) || !place || !["lived", "worked"].includes(how) || (lng !== undefined && !(Math.abs(lng) <= 180 && Math.abs(lat) <= 90))) fail(`${who} has a stay that does not fit`);
  if (!/^Q\d+/.test(e.id)) fail(`${who} has no source`);
  if (e.kind === "figure" && !e.ongoing && !e.vague && !e.approx) { figures++; lives[span] = (lives[span] ?? 0) + 1; }
}
if (figures > 500) for (let k = 40; k < 95; k++) if ((lives[k] ?? 0) > 1.2 * (((lives[k - 1] ?? 0) + (lives[k + 1] ?? 0)) / 2) + 40) fail(`${lives[k]} people lived exactly ${k} years, more than the ages beside it`);
// who was in power, by period: everybody once in each, under a state that is on the map in the reign
const spans = new Map();
for (const f of readdirSync(path.join(DATA, "borders"))) if (/^era_\d+\.json$/.test(f)) for (const g of read(`borders/${f}`).objects.b.geometries) { const p = g.properties; spans.set(p.NAME, [...(spans.get(p.NAME) ?? []), [p.FROM, p.TO]]); }
index.forEach((p, n) => {
  const rows = read(`reigns/${n}.json`), want = [...all.values()].filter((e) => e.kind === "ruler" && e.startYear <= p.to && e.endYear >= p.from);
  if (new Set(rows.map((r) => r[5])).size !== want.length || rows.length !== want.length) fail(`${rows.length} reigns are listed from ${p.from} to ${p.to}, and there are ${want.length}`);
  for (const r of rows) {
    if (!at.has(`${r[5]}|${r[6]}|${r[7]}`)) fail(`the list of reigns sends ${r[0]} (${r[5]}) to the wrong file`);
    for (const state of r[8]) if (!(spans.get(state) ?? []).some(([a, b]) => a <= r[3] && b >= r[2])) fail(`${r[0]} (${r[5]}) is said to rule ${state}, which is not on the map in those years`);
  }
});
const found = new Set();
for (const f of readdirSync(path.join(DATA, "names"))) for (const r of read(`names/${f}`)) {
  found.add(r[5]);
  if (!at.has(`${r[5]}|${r[6]}|${r[7]}`)) fail(`search sends ${r[0]} (${r[5]}) to the wrong file`);
}
let lost = 0;
for (const id of all.keys()) if (!found.has(id)) lost++;
console.log(`${all.size} people and events checked, ${lost} have a name search cannot use`);
if (bad.length) { console.log(`\n${bad.length} problem(s):`); for (const b of bad.slice(0, 60)) console.log("  " + b); process.exit(1); }
console.log(`${reigning.size} rulers, ${[...reigning.values()].filter((l) => l[1] !== "n").length} with a birth year`);
console.log("nothing wrong with them");
