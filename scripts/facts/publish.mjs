/**
 * The only thing that decides what a visitor can see.
 *
 * Rule: a record is published when it can be proved, not when it has not yet
 * been disproved. Anything that fails is left out and counted. There is no path
 * from staging/ to the app for people: the old import invented dates, and an
 * invented date cannot be told from a real one after the fact.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => JSON.parse(readFileSync(path.join(ROOT, p), "utf8"));
const maybe = (p) => (existsSync(path.join(ROOT, p)) ? read(p) : null);
const LAST = 2024;
const score = (n) => Math.max(3, Math.min(100, Math.round((100 * Math.log(n + 1)) / Math.log(350))));
const refused = {};
const no = (w) => { refused[w] = (refused[w] ?? 0) + 1; return null; };

const portraits = maybe("facts/portraits.json") ?? {};
const base = (r, i = "") => ({ id: r.q + i, name: r.name, description: r.about, wp: r.wp, prominence: score(r.fame), ...(portraits[r.q] ?? {}) });

const people = [], events = [];
const got = maybe("facts/imported/people.json");
for (const p of got ?? []) {
  if (p.reigns) {
    p.reigns.forEach((t, i) => {
      if (t.from > LAST) return no("starts after the map ends");
      people.push({
        ...base(p, i ? `#${i + 1}` : ""), kind: "ruler", category: t.realm, realmQ: t.realmQ, office: t.office,
        startYear: t.from, endYear: Math.min(t.to ?? LAST, LAST), ...(t.current || t.to > LAST ? { ongoing: true } : {}),
        lng: t.at[0], lat: t.at[1], place: t.place, placeRole: "seat",
      });
    });
    continue;
  }
  if (!p.life || !p.born) { no("no life dates or birthplace"); continue; }
  people.push({
    ...base(p), kind: "figure",
    startYear: p.life.from, endYear: p.life.living ? LAST : Math.min(p.life.to, LAST),
    ...(p.life.living || p.life.to > LAST ? { ongoing: true } : {}),
    ...(p.life.approx ? { approx: true } : {}), ...(p.life.vague ? { vague: true } : {}),
    lng: p.born.at[0], lat: p.born.at[1], place: p.born.place, placeRole: "born",
  });
}
// Reigns written by hand, one record per reign. Only used until the import runs.
if (!got) for (const f of ["ming", "timurid", "mali-mongol-rome"]) {
  const file = read(`canonical/rulers/${f}.json`);
  for (const p of Array.isArray(file) ? file : file.people) {
    if (f === "mali-mongol-rome" && !p.id.startsWith("mongol-")) continue;
    const y = (d) => (typeof d === "object" ? d.year : d);
    p.reigns.forEach((r, i) => people.push({
      id: i ? `${p.id}#${i + 1}` : p.id, kind: "ruler", name: p.canonicalName,
      category: f === "ming" ? "Ming Dynasty" : f === "timurid" ? "Timurid Empire" : "Mongol Empire",
      startYear: y(r.start), endYear: y(r.end), lng: p.place.lng, lat: p.place.lat, place: p.place.name, placeRole: "seat",
      wp: p.canonicalName === "Zhengtong Emperor" ? "Emperor Yingzong of Ming" : p.canonicalName, prominence: 60,
    }));
  }
}
const gotEvents = maybe("facts/imported/events.json");
for (const e of gotEvents ?? []) {
  if (e.from > LAST) { no("starts after the map ends"); continue; }
  events.push({ ...base(e), kind: "event", startYear: e.from, endYear: e.openEnd ? LAST : e.to, ...(e.openEnd ? { ongoing: true } : {}), ...(e.approx ? { approx: true } : {}), lng: e.at[0], lat: e.at[1], category: kindOf(e.name) });
}
// Until the new import has run: single-day battles and treaties only. Their
// date is a point in time in Wikidata, so the old importer could not bend it.
if (!gotEvents) for (const e of read("staging/events.json")) {
  if (!/^(Battle|Treaty|Peace) of /.test(e.name)) { no("event waiting for the new import"); continue; }
  events.push({ id: e.id, kind: "event", name: e.name, category: kindOf(e.name), startYear: e.startYear, endYear: e.endYear, lng: e.lng, lat: e.lat, prominence: e.prominence });
}
function kindOf(n) {
  if (/massacre|genocide|atrocit|lynching|pogrom/i.test(n)) return "atrocity";
  if (/treaty|peace of|convention|agreement|accord|charter|armistice/i.test(n)) return "treaty";
  if (/revolution|uprising|rebellion|revolt/i.test(n)) return "revolution";
  if (/battle|siege|war\b|wars\b|campaign|offensive|invasion|raid|landings/i.test(n)) return "battle";
  return "event";
}

writeFileSync(path.join(ROOT, "public/data/people.json"), JSON.stringify(people));
writeFileSync(path.join(ROOT, "public/data/events.json"), JSON.stringify(events));
console.log(`published ${people.length} people and terms, ${events.length} events`);
if (!got) console.log("  no people import yet: only the hand-checked records will show");
for (const [w, n] of Object.entries(refused)) console.log(`  left out ${n}: ${w}`);
