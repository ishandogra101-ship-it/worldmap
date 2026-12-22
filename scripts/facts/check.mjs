/**
 * Fails the build if a visitor could see something wrong.
 *
 *   npm run facts:check
 *
 * The old suite failed when something known was missing, so the way to make it
 * pass was to invent. This one never complains about a gap. It only complains
 * about a claim.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { feature } from "topojson-client";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => JSON.parse(readFileSync(path.join(ROOT, p), "utf8"));
const bad = [];
const fail = (area, msg) => bad.push(`[${area}] ${msg}`);

// ---- borders
const manifest = read("public/data/borders/manifest.json");
const eras = new Map();
const era = (f) => { if (!eras.has(f)) { const t = read(`public/data/${f}`); eras.set(f, feature(t, t.objects.b).features); } return eras.get(f); };
const row = (y) => manifest.reduce((m, r) => (r.year <= y ? r : m), manifest[0]);
const inRing = ([x, y], r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
const polys = (g) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates);
export const on = (y) => era(row(y).file.split("#")[0]).filter((f) => f.properties.FROM <= y && y <= f.properties.TO);
const near = (p, g) => Math.min(...polys(g).map((c) => (inRing(p, c[0]) && !c.slice(1).some((h) => inRing(p, h)) ? 0 : Math.min(...c[0].map((q) => Math.hypot(q[0] - p[0], q[1] - p[1]))))));
export const holder = (y, p) => on(y).map((f) => ({ n: f.properties.NAME, g: f.properties.SUBJECTO, d: near(p, f.geometry) })).filter((h) => h.d < 0.2).sort((a, b) => a.d - b.d)[0];

for (const c of read("facts/known-borders.json").checks) {
  const h = holder(c.year, c.at);
  if (!h || !new RegExp(c.holder, "i").test(`${h.n} ${h.g}`)) fail("borders", `${c.year} at ${c.at}: map says ${h?.n ?? "nobody"}, should match ${c.holder}`);
}
// every independent state since 1900: is its capital in somebody else's country?
const allowed = read("facts/occupations.json").list;
let compared = 0;
const wrongly = {};
for (const [state, cap, lng, lat, a, b] of read("facts/gleditsch-ward.json").capitals) {
  for (let y = Math.max(a + 1, 1900); y <= Math.min(b - 1, 2023); y++) {
    const h = holder(y, [lng, lat]); compared++;
    if (!h) continue;
    const foreign = /^(United States of America|Union of Soviet|British (Empire|Colonial|Africa)|Nazi Germany|Empire of Japan|Dutch East Indies|French (Fourth|Fifth)|French Indochina|Empire of Brazil)/.test(h.n);
    if (!foreign) continue;
    const own = { "United States of America": "United States of America", Russia: "Union of Soviet", Germany: "Nazi Germany", Japan: "Empire of Japan", "United Kingdom": "British", France: "French" }[state.replace(/ \(.*/, "")];
    if (own && h.n.startsWith(own)) continue;
    if (allowed.some((o) => o.state === state && o.holder && h.n.startsWith(o.holder) && y >= o.from && y <= o.to)) continue;
    const k = `${cap}, capital of ${state}, is drawn as ${h.n}`;
    (wrongly[k] ??= []).push(y);
  }
}
for (const [k, ys] of Object.entries(wrongly)) fail("borders", `${ys[0]}-${ys.at(-1)}: ${k}`);
if (manifest.some((r) => r.year === 0)) fail("borders", "there was no year 0");

// how big a state is, against figures anyone can look up (km²)
const extent = read("public/data/extent.json");
for (const [name, year, km2] of read("facts/known-borders.json").areas) {
  const got = extent.parts[name]?.find(([a, b]) => a <= year && year <= b)?.[2] ?? 0;
  if (Math.abs(got - km2) > km2 * 0.12) fail("borders", `${name} in ${year} measures ${got} km², should be about ${km2}`);
}

// ---- people and events
const LAST = 2024;
const all = [...read("src/data/highlights.json"), ...read("src/data/cities.json"), ...read("public/data/people.json"), ...read("public/data/events.json")];
const ids = new Set();
for (const e of all) {
  const who = `${e.name} (${e.id})`;
  if (ids.has(e.id)) fail("people", `${who} appears twice`); ids.add(e.id);
  if (e.startYear === 0 || e.endYear === 0) fail("people", `${who} uses year 0`);
  if (e.endYear > LAST || e.startYear > LAST) fail("people", `${who} runs past ${LAST}`);
  if (e.endYear < e.startYear) fail("people", `${who} ends before it starts`);
  const span = e.endYear - e.startYear;
  if (e.kind === "figure" && !e.vague && (span > 115 || (span < 8 && !e.ongoing))) fail("people", `${who} lives ${span} years`);
  if (e.kind === "ruler" && span > 75) fail("people", `${who} rules ${span} years`);
  if (!Number.isFinite(e.lng) || Math.abs(e.lng) > 180 || Math.abs(e.lat) > 90) fail("people", `${who} has no place on earth`);
  if (e.kind !== "event" && !e.wp) fail("people", `${who} has no article to check it against`);
}
// the shape an invented date leaves: far too many lives of one exact length
const figures = all.filter((e) => e.kind === "figure" && !e.ongoing && !e.vague);
if (figures.length > 500) {
  const n = {}; for (const e of figures) n[e.endYear - e.startYear] = (n[e.endYear - e.startYear] ?? 0) + 1;
  for (let k = 40; k < 95; k++) if ((n[k] ?? 0) > 2 * (((n[k - 1] ?? 0) + (n[k + 1] ?? 0)) / 2) + 20) fail("people", `${n[k]} people lived exactly ${k} years, far more than the ages beside it`);
}
if (existsSync(path.join(ROOT, "facts/imported/people.json"))) {
  const must = read("facts/must-have.json");
  const have = new Set(all.map((e) => e.wp));
  const gone = [...must.people, ...must.events].filter((t) => !have.has(t));
  if (gone.length) console.log(`missing from the must-have list (not an error, a to-do): ${gone.join("; ")}`);
}

// ---- stories: every stop names who the map shows there
for (const s of read("src/data/stories.json")) for (const p of s.stops) {
  if (!p.holder) continue;
  const h = holder(p.year, [p.lng, p.lat]);
  if (h?.n !== p.holder) fail("stories", `${s.title}, ${p.year}: caption is about ${p.holder}, map shows ${h?.n ?? "nobody"}`);
}

console.log(`${read("facts/known-borders.json").checks.length} known places, ${compared} capital-years, ${all.length} records checked`);
if (bad.length) { console.log(`\n${bad.length} problem(s):`); for (const b of bad.slice(0, 80)) console.log("  " + b); process.exit(1); }
console.log("no false claims found");
