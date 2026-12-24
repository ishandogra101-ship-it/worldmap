/** Articles on the test list that Wikipedia has since renamed. Writes facts/renamed.json. */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT, sleep } from "./lib.mjs";

const must = JSON.parse(readFileSync(path.join(ROOT, "facts/must-have.json"), "utf8"));
const titles = [...must.people, ...must.events], out = {};
for (let i = 0; i < titles.length; i += 50) {
  const q = new URLSearchParams({ action: "query", format: "json", redirects: "1", maxlag: "5", titles: titles.slice(i, i + 50).join("|") });
  for (let tries = 0; ; tries++) {
    const r = await fetch(`https://en.wikipedia.org/w/api.php?${q}`, { headers: { "User-Agent": "worldmap-history-atlas/1.0 (https://github.com/ishandogra101-ship-it/worldmap)" } });
    const j = r.ok ? await r.json() : null;
    if (j?.query) { for (const x of j.query.redirects ?? []) if (!x.tofragment) out[x.from] = x.to; break; }
    if (tries > 8) throw new Error(`Wikipedia did not answer: HTTP ${r.status}`);
    await sleep(Math.max(10, Number(r.headers.get("retry-after")) || 0) * 1000);
  }
  await sleep(1000);
}
writeFileSync(path.join(ROOT, "facts/renamed.json"), JSON.stringify(out, null, 1) + "\n");
console.log(out);
