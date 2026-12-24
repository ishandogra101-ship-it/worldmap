/**
 * Builds the files the app searches, from data that is already published.
 *
 *   node scripts/app/search.mjs <folder with GeoNames cities1000.txt, countryInfo.txt, admin1CodesASCII.txt>
 *
 * Nothing here is a new claim about history. It writes:
 *   data/changes.json          the years in which the map really changes
 *   data/search/states.json    every state on the map: its years and its modern name
 *   data/search/known.json     well-known people and events with their one-line description
 *   data/search/words.json     words that occur in well-known names, for spelling help
 *   data/search/regions.json   names of present-day provinces and countries
 *   data/search/towns/*.json   present-day towns, from GeoNames (CC BY 4.0)
 */
import fs from "node:fs";
import path from "node:path";
import { feature } from "topojson-client";

const D = path.resolve(import.meta.dirname, "../../public/data"), OUT = path.join(D, "search"), GEO = process.argv[2];
const read = (f) => JSON.parse(fs.readFileSync(path.join(D, f), "utf8"));
const write = (f, v) => { const p = path.join(D, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(v)); return fs.statSync(p).size; };
const plain = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const tsv = (f) => fs.readFileSync(path.join(GEO, f), "utf8").split("\n").filter((l) => l && l[0] !== "#").map((l) => l.split("\t"));

// --- years in which at least this much land changes hands, or changes its name
const LEAST_KM2 = 1000;
const parts = read("extent.json").parts, moved = new Map();
const mark = (y, km2) => moved.set(y, Math.max(moved.get(y) ?? 0, km2 ?? 0));
for (const spans of Object.values(parts)) {
  let prev = null;
  for (const s of spans) {
    if (prev && s[0] > prev[1] + 1) { mark(prev[1] + 1, prev[2]); prev = null; }
    mark(s[0], Math.abs((s[2] ?? 0) - (prev?.[2] ?? 0)));
    prev = s;
  }
  if (prev) mark(prev[1] + 1, prev[2]);
}
const drawn = read("borders/manifest.json").map((r) => r.year);
const changes = drawn.filter((y, i) => i === 0 || (moved.get(y) ?? 0) >= LEAST_KM2);
write("changes.json", changes);

// --- states, and what the present-day ones are called in daily speech
const inRing = (r, x, y) => { let odd = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) odd = !odd; return odd; };
const holds = (g, x, y) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates).some((p) => inRing(p[0], x, y) && !p.slice(1).some((h) => inRing(h, x, y)));
const last = read("borders/manifest.json").at(-1).file.split("#");
const topo = read(last[0]), today = feature(topo, topo.objects.b).features.filter((f) => f.properties.FROM <= +last[1] && +last[1] <= f.properties.TO);
const towns = tsv("cities1000.txt"), lands = tsv("countryInfo.txt");
const spoken = new Map();
for (const c of lands) {
  const cap = towns.find((t) => t[7] === "PPLC" && t[8] === c[0]);
  const at = cap && today.find((f) => holds(f.geometry, +cap[5], +cap[4]));
  if (!at) continue;
  const km2 = parts[at.properties.NAME]?.at(-1)?.[2] ?? 0, near = km2 / (+c[6] || 1);
  // Monaco's capital lies inside France on this map; its size gives it away
  if (near > 0.5 && near < 2) spoken.set(at.properties.NAME, [...(spoken.get(at.properties.NAME) ?? []), c[4], c[0], c[1], c[3]]);
}
const states = Object.entries(parts).filter(([, s]) => s.length).map(([name, s]) => {
  const peak = s.reduce((m, q) => ((q[2] ?? 0) > (m[2] ?? 0) ? q : m), s[0]);
  const also = [...new Set(spoken.get(name) ?? [])].filter((n) => n && n !== name);
  return [name, s[0][0], s.at(-1)[1], peak[0], Math.round(peak[2] ?? 0), ...(also.length ? [also] : [])];
}).sort((a, b) => b[4] - a[4]);
write("search/states.json", states);

// --- well-known people and events, with the words that describe them
const WELL_KNOWN = 6000;
const rows = new Map();
for (const f of fs.readdirSync(path.join(D, "names"))) for (const r of read(`names/${f}`)) if (r[4] >= 45) rows.set(`${r[5]}`, r);
const text = new Map();
for (const f of ["people.json", "events.json", ...fs.readdirSync(path.join(D, "time")).filter((n) => /^\d/.test(n)).map((n) => `time/${n}`)]) {
  for (const e of read(f)) if (e.description && rows.has(e.id)) text.set(e.id, e.description);
}
const ranked = [...rows.values()].sort((a, b) => b[4] - a[4]);
const events = ranked.filter((r) => r[1] === "e").slice(0, 4000), people = ranked.filter((r) => r[1] !== "e").slice(0, WELL_KNOWN);
const known = [...events, ...people].filter((r) => text.has(r[5])).map((r) => [...r, text.get(r[5])]);
write("search/known.json", known);

// --- words for spelling help
const words = new Map();
const learn = (name, weight) => { for (const w of plain(name).split(" ")) if (w.length >= 4 && !/\d/.test(w)) words.set(w, Math.max(words.get(w) ?? 0, Math.round(weight))); };
for (const r of ranked) if (r[4] >= (r[1] === "e" ? 45 : 58)) learn(r[0], r[4]);
for (const s of states) { learn(s[0], s[4] > 1e5 ? 80 : 55); for (const a of s[5] ?? []) learn(a, 95); }
for (const t of towns) if (+t[14] >= 1e5) learn(t[2], 40 + Math.log10(+t[14]) * 8);
const spell = [...words].sort((a, b) => b[1] - a[1]);
write("search/words.json", { w: spell.map((x) => x[0]).join(" "), n: spell.map((x) => x[1]) });

// --- towns: [name, province or country code, latitude, longitude, people, another name it is found by]
const SKIP = new Set(["PPLX", "PPLH", "PPLQ", "PPLW", "PPLCH"]), LEAST = 1000, MOST = 2500;
const region = Object.fromEntries(tsv("admin1CodesASCII.txt").map((r) => [r[0], r[1]]));
const shards = new Map(), used = new Set();
const put = (word, row, also) => {
  const k = word.slice(0, 3);
  if (k.length < 2) return;
  if (!shards.has(k)) shards.set(k, new Map());
  const m = shards.get(k), id = row.slice(0, 4).join("|"), had = m.get(id);
  if (!had) m.set(id, also ? [...row, also] : row);
  else if (also && had[5]) had[5] += `|${also}`;
};
let count = 0;
// GeoNames puts Kalka in the wrong Indian state. Such rows mostly lack a district
// too, so where a missing district is rare, those towns are shown by country only.
const rows1 = new Map(), bare = new Map();
for (const t of towns) { rows1.set(t[8], (rows1.get(t[8]) ?? 0) + 1); if (!t[11]) bare.set(t[8], (bare.get(t[8]) ?? 0) + 1); }
const unsure = (t) => !t[11] && bare.get(t[8]) / rows1.get(t[8]) < 0.1;
// "Kalka", not "Kālka": marks that only show how to say a name, outside the languages that write them
const KEEP_MARKS = new Set(["LV", "LT", "NZ", "WS", "TO", "CK", "NU", "PF", "VN"]);
const spelt = (t) => (KEEP_MARKS.has(t[8]) ? t[1] : t[1].normalize("NFD").replace(/[\u0304\u0323\u0331]/g, "").normalize("NFC").replace(/[\u02bb\u02bc\u02be\u02bf]/g, "'"));
for (const t of towns) {
  const pop = +t[14];
  if (SKIP.has(t[7]) || (pop < LEAST && t[7] !== "PPLC")) continue;
  const code = !unsure(t) && region[`${t[8]}.${t[10]}`] ? `${t[8]}.${t[10]}` : t[8];
  used.add(code); count++;
  const row = [spelt(t), code, +(+t[4]).toFixed(3), +(+t[5]).toFixed(3), pop];
  const own = plain(t[1]).split(" ");
  own.forEach((w, i) => { if (i === 0 || (pop >= 20000 && w.length > 3)) put(w, row); });
  if (pop < 100000 && t[7] !== "PPLC") continue;
  // Bombay for Mumbai: only names that spelling help would not reach on its own
  const seen = new Set(own.map((w) => w.slice(0, 3)));
  for (const a of t[3].split(",")) {
    const p = plain(a);
    if (!/^[A-Z][A-Za-z' -]{3,24}$/.test(a) || seen.has(p.slice(0, 3))) continue;
    put(p, row, a);
  }
}
// one file for two letters, or for three where two would make a file too large for a phone
fs.rmSync(path.join(OUT, "towns"), { recursive: true, force: true });
const pairs = new Map(), split = [];
for (const [k, m] of shards) { const two = k.slice(0, 2); pairs.set(two, [...(pairs.get(two) ?? []), [k, m]]); }
let lost = 0, bytes = 0, files = 0;
const save = (k, list) => { const l = [...new Map(list.map((x) => [x.slice(0, 4).join("|") + (x[5] ?? ""), x])).values()].sort((x, y) => y[4] - x[4]); lost += Math.max(0, l.length - MOST); files++; bytes += write(`search/towns/${k}.json`, l.slice(0, MOST)); };
for (const [two, group] of pairs) {
  if (group.reduce((n, [, m]) => n + m.size, 0) <= 1200) { save(two, group.flatMap(([, m]) => [...m.values()])); continue; }
  split.push(two);
  for (const [k, m] of group) save(k, [...m.values()]);
}
write("search/regions.json", { split: split.join(" "), ...Object.fromEntries(lands.map((c) => [c[0], c[4]])), ...Object.fromEntries([...used].filter((c) => region[c]).map((c) => [c, region[c]])) });

const kb = (f) => Math.round(fs.statSync(path.join(D, f)).size / 1024) + " KB";
console.log(`${changes.length} years of change out of ${drawn.length}`);
console.log(`${states.length} states, ${spoken.size} with a present-day name, ${kb("search/states.json")}`);
console.log(`${known.length} well-known people and events, ${kb("search/known.json")}; ${spell.length} words, ${kb("search/words.json")}`);
console.log(`${count} towns in ${files} files, ${(bytes / 1e6).toFixed(1)} MB; ${lost} rows dropped from full files`);
