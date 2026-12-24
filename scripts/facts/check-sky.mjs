/**
 * Checks every round of Same Sky again, from the published files and not from the script that chose them.
 * Runs with every build: node scripts/facts/check-sky.mjs
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
const read = (p) => JSON.parse(readFileSync(new URL(`../../${p}`, import.meta.url)));
const there = (p) => existsSync(new URL(`../../${p}`, import.meta.url));
const chosen = read("facts/same-sky.json"), openers = read("src/sky/openers.json"), refuse = read("facts/same-sky-refuse.json");
const lives = new Map(read("public/data/lives.json").map((r) => [r[0], r]));
const refused = new Set(Object.values(refuse).filter(Array.isArray).flat());
const wrong = [], fail = (where, what) => wrong.push(`${where}: ${what}`);

const before = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const years = (a, b) => b[0] - a[0] - (a[0] < 0 && b[0] > 0 ? 1 : 0) - (b[1] < a[1] || (b[1] === a[1] && b[2] < a[2]) ? 1 : 0);
const km = (a, b) => { const r = Math.PI / 180, h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };

function pair(at, z, facts) {
  const { shown: a, stranger: b } = z;
  for (const p of [a, b]) {
    const own = lives.get(p.id);
    if (!own) { fail(at, `${p.name} cannot be found by name`); continue; }
    if (own[3] !== p.born[0] || own[4] !== p.died[0]) fail(at, `${p.name} has other years in the list of names`);
    if (own[8]) fail(at, `${p.name} has dates that are only about right`);
    if (own[11] || refused.has(p.name)) fail(at, `${p.name} is on the list of people left out`);
    if (p.born.length !== 3 || p.died.length !== 3 || [...p.born, ...p.died].some((n) => !Number.isInteger(n) || n === 0)) fail(at, `${p.name} has no exact dates`);
    const age = years(p.born, p.died);
    if (age < 1 || age > 100) fail(at, `${p.name} lived ${age} years`);
    if (!Number.isFinite(p.lng) || !Number.isFinite(p.lat) || !p.place) fail(at, `${p.name} has no birthplace`);
    if (!there(`public/meet/${p.id}.webp`)) fail(at, `${p.name} has no portrait`);
    if (!p.pic?.[0] || !/^(public domain|cc|pd|no restrictions|godl|ogl|attribution)/i.test(p.pic[1]) || !p.pic[2].startsWith("https://commons.wikimedia.org/wiki/File:")) fail(at, `${p.name} has a portrait with no maker, licence or link`);
  }
  const from = before(a.born, b.born) > 0 ? a.born : b.born, to = before(a.died, b.died) < 0 ? a.died : b.died, shared = years(from, to);
  if (shared < 5) fail(at, `${a.name} and ${b.name} share ${shared} years`);
  if (!(z.year > from[0] && z.year < to[0])) fail(at, `${z.year} is not inside both lives`);
  const [first, last] = before(a.died, b.died) < 0 ? [a, b] : [b, a];
  if (z.line[0] !== last.name || z.line[2] !== first.name || z.line[1] !== years(last.born, first.died)) fail(at, `the last line is not true: ${z.line.join(" ")}`);
  // far apart in place and in what they did, or together only briefly, one old and the other young
  const apart = Math.abs(years(...(before(a.born, b.born) < 0 ? [a.born, b.born] : [b.born, a.born])));
  const [f, g] = [facts.people[a.id], facts.people[b.id]];
  const wide = f.region !== g.region && km(a, b) > 2500 && f.field !== g.field, brief = shared <= 14 && apart >= 50 && (f.field !== g.field || f.region !== g.region);
  if (!wide && !brief) fail(at, `${a.name} and ${b.name} are not far apart`);
}

if (chosen.rounds.length !== 365) fail("list", `${chosen.rounds.length} rounds`);
if (readdirSync(new URL("../../public/data/sky/", import.meta.url)).length !== 365) fail("files", "there are not 365");
const last = new Map(), days = chosen.rounds.length;
chosen.rounds.forEach((r, i) => {
  const z = read(`public/data/sky/${i + 1}.json`), at = `round ${i + 1}`;
  if (z.shown.id !== r.shown || z.stranger.id !== r.stranger) fail(at, "is not the round that was chosen");
  pair(at, z, chosen);
  if (!z.stranger.field || !z.event?.[0] || !(z.event[1] > z.stranger.born[0] && z.event[1] < z.stranger.died[0])) fail(at, "has a clue missing or outside the life");
  const names = z.stranger.name.split(/\W+/).filter((w) => w.length > 3);
  if (names.some((w) => z.event[0].includes(w) || z.stranger.field.toLowerCase().includes(w.toLowerCase()))) fail(at, "gives the name away in a clue");
  for (const q of [r.shown, r.stranger]) for (const d of last.get(q) ?? []) if (Math.min(i - d, days - (i - d)) < 182) fail(at, `${chosen.people[q].name} was here ${i - d} days ago`);
  for (const q of [r.shown, r.stranger]) last.set(q, [...(last.get(q) ?? []), i]);
});
// any seven days in a row, over the end of the year too
for (let i = 0; i < days; i++) {
  let n = 0;
  for (let k = 0; k < 7; k++) { const r = chosen.rounds[(i + k) % days]; if (chosen.people[r.shown].indian || chosen.people[r.stranger].indian) n++; }
  if (n < 2) fail(`the week from round ${i + 1}`, `has ${n} Indian people`);
}
const met = new Set(chosen.rounds.map((r) => [r.shown, r.stranger].sort().join()));
if (met.size !== days) fail("list", "the same two people meet twice");
openers.forEach((z, i) => { pair(`opening pair ${i + 1}`, z, chosen); if (met.has([z.shown.id, z.stranger.id].sort().join())) fail(`opening pair ${i + 1}`, "is also a round, and would give it away"); });

console.log(`${days} rounds of Same Sky with ${last.size} people, and ${openers.length} opening pairs checked`);
if (wrong.length) { console.log(`\n${wrong.length} problem(s):`); wrong.slice(0, 60).forEach((w) => console.log("  " + w)); process.exit(1); }
console.log("nothing wrong with them");
