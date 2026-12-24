/**
 * A hundred records picked at random, checked against a second source: the text
 * of the Wikipedia article, which people write separately from Wikidata.
 *
 *   node scripts/wikidata/prove.mjs [seed]
 *   node scripts/wikidata/prove.mjs [seed] rulers     50 reigns and 50 events: most of the first hundred are modern people
 *
 * It says "agrees", "differs" or "cannot tell". Nothing is dropped from the
 * sample, and "differs" is for a person to read, so the article's words are kept.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT, sleep } from "./lib.mjs";

const UA = "worldmap-history-atlas/1.0 (https://github.com/ishandogra101-ship-it/worldmap)";
const seed = Number(process.argv[2] ?? 1);
const dir = path.join(ROOT, "public/data/time");
const all = new Map();
for (const f of readdirSync(dir)) if (/^\d+(-\d+)?\.json$/.test(f)) for (const e of JSON.parse(readFileSync(path.join(dir, f), "utf8"))) all.set(e.id, { ...e, kind: e.kind ?? "figure", wp: e.wp === 0 ? undefined : e.wp ?? e.name });
const list = [...all.values()].sort((a, b) => (a.id < b.id ? -1 : 1)), second = process.argv[3] === "rulers";

let s = seed >>> 0;
const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const sample = new Set();
const draw = (from, n) => { const upTo = sample.size + Math.min(n, from.length); while (sample.size < upTo) sample.add(from[Math.floor(rnd() * from.length)]); };
if (second) for (const k of ["ruler", "event"]) draw(list.filter((e) => e.kind === k), 50); else draw(list, 100);

const said = (y) => (y < 0 ? new RegExp(`\\b${-y}\\b[^.;)]{0,40}\\bBCE?\\b`) : y < 1000 ? new RegExp(`(\\bAD ${y}\\b|\\b${y}\\b)`) : new RegExp(`\\b${y}\\b`));
const km = (a, b) => { const r = Math.PI / 180, h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };

async function pages(titles, params) {
  for (let i = 0; ; i++) {
    const r = await fetch("https://en.wikipedia.org/w/api.php", { method: "POST", headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(60000),
      body: new URLSearchParams({ action: "query", format: "json", formatversion: "2", redirects: "1", maxlag: "5", titles: titles.join("|"), ...params }) }).catch(() => null);
    const j = r?.ok ? await r.json() : null;
    if (j && !j.error) {
      const back = new Map();
      for (const n of [...(j.query.normalized ?? []), ...(j.query.redirects ?? [])]) back.set(n.from, n.to);
      const by = new Map(j.query.pages.map((p) => [p.title, p]));
      return (t) => { for (let k = 0; k < 4 && back.has(t); k++) t = back.get(t); return by.get(t); };
    }
    if (i > 60) throw new Error("Wikipedia did not answer");
    await sleep(Math.max(Number(r?.headers.get("retry-after")) || 0, 10) * 1000);
  }
}

const out = [];
const withPage = [...sample].filter((e) => e.wp);
for (const e of sample) if (!e.wp) out.push({ id: e.id, name: e.name, kind: e.kind, verdict: "cannot tell", why: "no English article" });
for (let i = 0; i < withPage.length; i += 10) {
  const part = withPage.slice(i, i + 10), titles = part.map((e) => e.wp);
  const text = await pages(titles, { prop: "extracts", explaintext: "1", exintro: "1", exlimit: "10" });
  await sleep(1000);
  const spot = await pages(titles, { prop: "coordinates", colimit: "max" });
  await sleep(1000);
  for (const e of part) {
    const t = text(e.wp)?.extract ?? "", at = spot(e.wp)?.coordinates?.[0];
    const row = { id: e.id, name: e.name, kind: e.kind, from: e.startYear, to: e.endYear, wp: e.wp, text: t.slice(0, 420) };
    const need = e.ongoing ? [e.startYear] : [...new Set([e.startYear, e.endYear])];
    const found = need.filter((y) => said(y).test(t));
    if (e.vague || e.approx) row.dates = "shown as about";
    row.verdict = found.length === need.length ? "agrees" : /\b\d{3,4}\b/.test(t) ? "to read" : "cannot tell";
    if (e.kind === "event" && at && e.lng !== undefined) { row.km = Math.round(km(e, { lng: at.lon, lat: at.lat })); if (row.km > 100) row.verdict = "to read"; }
    out.push(row);
  }
}
writeFileSync(path.join(ROOT, second ? "facts/sample-rulers.json" : "facts/sample.json"), JSON.stringify({ seed, from: list.length, rows: out }, null, 1) + "\n");
const n = {}; for (const r of out) n[r.verdict] = (n[r.verdict] ?? 0) + 1;
console.log(n);
for (const r of out) if (r.verdict === "to read") console.log(`${r.id} ${r.name} | shown ${r.from} to ${r.to}${r.dates ? " about" : ""}${r.km > 100 ? ` | ${r.km} km apart` : ""} | ${r.text.slice(0, 260).replace(/\n/g, " ")}`);
