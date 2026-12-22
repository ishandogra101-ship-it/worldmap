/**
 * Borders, from one published source, with every correction on record.
 *
 * Source: Cliopatria (Seshat Global History Databank), CC BY 4.0.
 * Bennett et al., Scientific Data 12, 247 (2025), doi:10.1038/s41597-025-04516-9
 *
 * Every shape in it carries the first and last year it applies to, so the map
 * for a year is simply every shape valid in that year. This script simplifies
 * the outlines for the web and splits them into eras. Land the source does not
 * cover stays blank. Known mistakes in the source are corrected first, each one
 * listed with its reason in facts/border-fixes.json, using only shapes the
 * source itself draws.
 *
 *   node scripts/facts/build-borders.mjs [path/to/cliopatria.geojson]
 */
import { execFileSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from "node:fs";
import path from "node:path";
import { feature } from "topojson-client";
import { fileURLToPath } from "node:url";
import { fixBorders } from "./fix-borders.mjs";

/** Pinned, so the same command always builds the same map. */
const COMMIT = "04b4e06bb4cce4f4834a057efbd23d4453619256";
const URL_ZIP = `https://github.com/Seshat-Global-History-Databank/cliopatria/raw/${COMMIT}/cliopatria.geojson.zip`;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const WORK = path.join(ROOT, ".cache", "cliopatria");
const OUT = path.join(ROOT, "public", "data", "borders");
const FIRST = -3000;
const LAST = 2024;
/** Era boundaries, chosen so no single download is large. */
const CUTS = [-3000, -500, 1, 400, 800, 1100, 1300, 1500, 1650, 1780, 1850, 1900, 1935, 1960, LAST + 1];

mkdirSync(WORK, { recursive: true });
let src = process.argv[2];
if (!src) {
  src = path.join(WORK, "cliopatria.geojson");
  if (!existsSync(src)) {
    const zip = path.join(WORK, "c.zip");
    execFileSync("curl", ["-fsSL", "-o", zip, URL_ZIP], { stdio: "inherit" });
    execFileSync("unzip", ["-oq", zip, "-d", WORK], { stdio: "inherit" });
  }
}

const raw = JSON.parse(readFileSync(src, "utf8"));
const fixes = JSON.parse(readFileSync(path.join(ROOT, "facts/border-fixes.json"), "utf8"));
const { starts } = JSON.parse(readFileSync(path.join(ROOT, "facts/gleditsch-ward.json"), "utf8"));
const fixed = fixBorders(raw.features, fixes, starts);
console.log(fixed.log.join("\n"));
src = path.join(WORK, "fixed.geojson");
{
  const fd = openSync(src, "w");
  writeSync(fd, '{"type":"FeatureCollection","features":[\n');
  fixed.features.forEach((f, i) => writeSync(fd, (i ? ",\n" : "") + JSON.stringify(f)));
  writeSync(fd, "\n]}");
  closeSync(fd);
}

const topoFile = path.join(WORK, "all.topo.json");
execFileSync(process.execPath, [
  "--max-old-space-size=6500", path.join(ROOT, "node_modules", ".bin", "mapshaper"), src,
  "-filter", 'Type=="POLITY"',
  "-simplify", "dp", "interval=4000", "keep-shapes", "no-repair",
  "-o", topoFile, "format=topojson", "quantization=36000",
], { stdio: ["ignore", "ignore", "inherit"] });

const topo = JSON.parse(readFileSync(topoFile, "utf8"));
const all = Object.values(topo.objects)[0].geometries;

/** The source writes the years either side of the era as 0 and 1. There was no year 0. */
const noZero = (y) => (y === 0 ? -1 : y);
const next = (y) => (y === -1 ? 1 : y + 1);
/** A name in brackets is a whole made of parts, e.g. "(British Empire)". */
const isWhole = (n) => n.startsWith("(");
const bare = (n) => (n.startsWith("(") && n.endsWith(")") ? n.slice(1, -1) : n);

/** km², measured from the shape that is drawn. The source's own figure is wrong for any shape we corrected. */
const rad = Math.PI / 180;
const ringArea = (r) => { let a = 0; for (let i = 0; i < r.length - 1; i++) a += (r[i + 1][0] - r[i][0]) * rad * (2 + Math.sin(r[i][1] * rad) + Math.sin(r[i + 1][1] * rad)); return Math.abs((a * 6371.0088 ** 2) / 2); };
const areaOf = (g) => { const c = feature(topo, g).geometry; return (c.type === "Polygon" ? [c.coordinates] : c.coordinates).reduce((n, q) => n + ringArea(q[0]) - q.slice(1).reduce((m, h) => m + ringArea(h), 0), 0); };

const parts = [];
const held = { parts: {}, wholes: {} };
for (const g of all) {
  const p = g.properties;
  const from = noZero(p.FromYear), to = noZero(p.ToYear);
  const key = bare(p.Name);
  if (isWhole(p.Name) || !g.arcs) continue;
  const whole = p.MemberOf ? bare(p.MemberOf.split(";")[0]) : key;
  const km2 = areaOf(g);
  (held.parts[key] ??= []).push([from, to, km2]);
  (held.wholes[whole] ??= []).push([from, to, km2]);
  parts.push({
    type: g.type, arcs: g.arcs,
    properties: { NAME: key, SUBJECTO: whole, FROM: from, TO: to, WP: p.Wikipedia || undefined },
  });
}
/** Add up every piece held in the same years, and join years in which nothing changed. */
const extent = {};
for (const [kind, names] of Object.entries(held)) {
  extent[kind] = {};
  for (const [name, list] of Object.entries(names)) {
    if (kind === "wholes" && held.parts[name] && list.length === held.parts[name].length) continue;
    const edges = [...new Set(list.flatMap(([a, b]) => [a, next(b)]))].sort((x, y) => x - y);
    const out = [];
    edges.slice(0, -1).forEach((a, i) => {
      const b = edges[i + 1] === 1 ? -1 : edges[i + 1] - 1;
      const sum = Math.round(list.reduce((n, [f, t, k]) => (f <= a && b <= t ? n + k : n), 0));
      if (!sum) return;
      const last = out.at(-1);
      if (last && next(last[1]) === a && Math.abs(last[2] - sum) < sum * 0.002) last[1] = b;
      else out.push([a, b, sum]);
    });
    extent[kind][name] = out;
  }
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const fileFor = new Map();
for (let i = 0; i < CUTS.length - 1; i++) {
  const a = CUTS[i], b = CUTS[i + 1];
  const mine = parts.filter((g) => g.properties.FROM < b && g.properties.TO >= a);
  const remap = new Map();
  const arcs = [];
  const re = (x) => x.map((v) => {
    if (Array.isArray(v)) return re(v);
    const id = v < 0 ? ~v : v;
    if (!remap.has(id)) { remap.set(id, arcs.length); arcs.push(topo.arcs[id]); }
    return v < 0 ? ~remap.get(id) : remap.get(id);
  });
  const geometries = mine.map((g) => ({ ...g, arcs: re(g.arcs) }));
  const name = `era_${String(i).padStart(2, "0")}.json`;
  writeFileSync(path.join(OUT, name), JSON.stringify({
    type: "Topology", transform: topo.transform, arcs,
    objects: { b: { type: "GeometryCollection", geometries } },
  }));
  fileFor.set(a, name);
}

// Every year in which anything on the map changes.
const years = new Set([FIRST]);
for (const g of parts) {
  const { FROM, TO } = g.properties;
  if (FROM > FIRST && FROM <= LAST) years.add(FROM);
  if (TO >= FIRST && next(TO) <= LAST) years.add(next(TO));
}
const eraOf = (y) => fileFor.get([...CUTS].reverse().find((c) => c <= y));
const manifest = [...years].sort((x, y) => x - y).map((y) => ({ year: y, file: `borders/${eraOf(y)}#${y}` }));
writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest));
writeFileSync(path.join(ROOT, "public", "data", "extent.json"), JSON.stringify(extent));
console.log(`${parts.length} shapes, ${new Set(parts.map((g) => g.properties.NAME)).size} states, ${manifest.length} years where the map changes`);
