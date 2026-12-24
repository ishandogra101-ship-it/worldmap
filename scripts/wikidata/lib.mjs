/** Asking Wikidata politely, and keeping what came back so a stopped run can go on. */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const WORK = path.join(ROOT, ".cache/wikidata");
const UA = "worldmap-history-atlas/1.0 (https://github.com/ishandogra101-ship-it/worldmap)";
/** How long one request may keep being told "try later" before the part stops. A later run goes on from there. */
const PATIENCE = 3 * 60 * 60 * 1000;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Raised when a query is too big for the 60 seconds Wikidata allows, so the caller can cut it in two. */
export class TooBig extends Error {}

async function patient(ask) {
  const began = Date.now();
  for (let i = 0; ; i++) {
    let why, after = 0;
    try {
      const r = await ask();
      if (r.done !== undefined) return r.done;
      why = r.why; after = r.after ?? 0;
      if (r.lag) {   // it is behind with its own work: look again shortly, as its guide asks
        if (Date.now() - began > PATIENCE || outOfTime()) throw new Error(`gave up waiting: ${why}`);
        await sleep(Math.max(after, 10) * 1000);
        i--;
        continue;
      }
    } catch (e) {
      if (e instanceof TooBig) throw e;
      why = e.message;
    }
    if (Date.now() - began > PATIENCE) throw new Error(`gave up waiting: ${why}`);
    const wait = Math.max(after, Math.min(2 ** i, 120));
    if (wait >= 30) console.log(`  waiting ${wait}s: ${String(why).slice(0, 160)}`);
    await sleep(wait * 1000);
  }
}

const PREFIX = `PREFIX wd: <http://www.wikidata.org/entity/> PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX wikibase: <http://wikiba.se/ontology#> PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
PREFIX p: <http://www.wikidata.org/prop/> PREFIX ps: <http://www.wikidata.org/prop/statement/>
PREFIX pq: <http://www.wikidata.org/prop/qualifier/> PREFIX pqv: <http://www.wikidata.org/prop/qualifier/value/>
PREFIX psn: <http://www.wikidata.org/prop/statement/value-normalized/> PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#> PREFIX hint: <http://www.bigdata.com/queryHints#>\n`;

/** Rows of a query, with item links cut down to their ids. */
export async function sparql(query) {
  const text = await patient(async () => {
    const r = await fetch("https://query.wikidata.org/sparql", {
      method: "POST", signal: AbortSignal.timeout(90_000),
      headers: { "User-Agent": UA, Accept: "text/tab-separated-values", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ query: PREFIX + query }),
    }).catch((e) => { if (e.name === "TimeoutError") throw new TooBig("no answer in 90 seconds"); throw e; });
    const body = await r.text();
    if (r.ok) {
      // a query stopped halfway still answers 200, with the error printed under the rows
      if (/TimeoutException|QueryTimeout/.test(body.slice(-20000))) throw new TooBig("stopped halfway");
      return { done: body };
    }
    if (r.status === 500 && /Timeout/.test(body)) throw new TooBig("over 60 seconds");
    if (r.status === 400) throw new Error(`bad query: ${body.slice(0, 300)}`);
    return { why: `HTTP ${r.status}`, after: Number(r.headers.get("retry-after")) || 0 };
  });
  await sleep(300);
  return text.trim().split("\n").slice(1).map((l) => l.split("\t").map((c) => c.replace(/^<http:\/\/www\.wikidata\.org\/entity\/(.+)>$/, "$1").replace(/^"(.*)"(@\w+|\^\^.*)?$/, "$1")));
}

/**
 * Whole records by id, up to 50 at a time. Wikimedia allows 200 requests a minute
 * and 3 at once: three parts run together, each asking no more than once a second.
 */
let last = 0;
export async function records(ids, props = "claims|labels|descriptions|sitelinks") {
  await sleep(Math.max(0, last + 1000 - Date.now()));
  last = Date.now();
  const j = await patient(async () => {
    const r = await fetch("https://www.wikidata.org/w/api.php", {
      method: "POST", signal: AbortSignal.timeout(120_000),
      headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ action: "wbgetentities", format: "json", formatversion: "1", maxlag: "5", languages: "en|mul", props, ids: ids.join("|") }),
    });
    const after = Number(r.headers.get("retry-after")) || 0;
    if (!r.ok) return { why: `HTTP ${r.status}`, after };
    const body = await r.json();
    return body.error ? { why: body.error.info, after, lag: body.error.code === "maxlag" } : { done: body };
  });
  return Object.values(j.entities);
}

/** A file of JSON lines that is only ever added to. */
export function journal(name) {
  const file = path.join(WORK, `${name}.jsonl`);
  mkdirSync(path.dirname(file), { recursive: true });
  const rows = existsSync(file) ? readFileSync(file, "utf8").split("\n").flatMap((l) => { try { return l ? [JSON.parse(l)] : []; } catch { return []; } }) : [];
  // a line cut off by a stop would swallow the next one
  if (rows.length) writeFileSync(file, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  return { rows, add: (list) => list.length && appendFileSync(file, list.map((r) => JSON.stringify(r)).join("\n") + "\n") };
}

/** Stops a part cleanly before the machine is taken away, so that what it found is saved. */
const STOP = Date.now() + Number(process.env.MINUTES ?? 320) * 60_000;
export const outOfTime = () => Date.now() > STOP;
