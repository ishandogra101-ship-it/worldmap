/** What every test here needs: the app as it is in src/, in a real browser. */
import { existsSync } from "node:fs";
import { after, before } from "node:test";
import { chromium } from "playwright-core";
import { createServer } from "vite";

let server, browser;
export let url;
before(async () => {
  server = await createServer({ server: { port: 0, host: "127.0.0.1", watch: null, hmr: false }, logLevel: "error" });
  await server.listen();
  url = `http://127.0.0.1:${server.httpServer.address().port}/`;
  const own = "/opt/pw-browsers/chromium";
  browser = await chromium.launch({ executablePath: process.env.CHROME ?? (existsSync(own) ? own : undefined), args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  // on the very first visit vite prepares the libraries and loads the page once more, which no test should meet
  const p = await page();
  await p.goto(url);
  await p.waitForFunction(() => window.__map, null, { timeout: 40_000 }).catch(() => p.waitForFunction(() => window.__map));
  await p.context().close();
}, { timeout: 60_000 });
after(async () => { await browser?.close(); await server?.close(); });

/** Only our own files: these tests are about our code, not about somebody else's server. */
export async function page(setup, arg, more = {}) {
  const c = await browser.newContext({ viewport: { width: 900, height: 600 }, ...more });
  await c.route((u) => u.hostname !== "127.0.0.1", (r) => r.abort());
  const p = await c.newPage();
  if (setup) await p.addInitScript(setup, arg);
  return p;
}
/** The names of the states that stand on the map. */
export const states = (p) => p.evaluate(() => window.__states?.() ?? []);
export const until = async (f, ok, ms = 20_000) => { let got; for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (ok(got = await f())) return got; return got; };

/** The app at some link, once its states can be touched. */
export async function open(link = "", more = {}, setup, arg) {
  const p = await page(setup, arg, more);
  await p.goto(url + link);
  const got = await until(() => states(p), (l) => l.length > 0, 40_000);
  if (!got.length) throw new Error("no states on the map");
  return p;
}
/** The year as the dial tells it to a screen reader. */
export const year = (p) => p.evaluate(() => Number(document.querySelector("[role=slider][aria-label=Year]")?.getAttribute("aria-valuenow")));
/** Everything the page says about the year, once time rests: the mark, the figures, the promise in the store, the names and the borders. */
export async function atRest(p) {
  await p.waitForFunction(() => !window.__clock.moving, null, { timeout: 30_000 });
  return p.evaluate(async () => {
    const { mapController } = await import("/src/map/HistoricalMap.tsx"), { statesOf } = await import("/src/map/world.ts"), { store } = await import("/src/app/store.ts"), { yearOf } = await import("/src/timeline/prepared.ts");
    await mapController.caughtUp();
    const y = store.get().year, big = document.querySelector(".dial__year")?.textContent ?? "";
    return { store: y, mark: yearOf(window.__clock.pos), slider: Number(document.querySelector("#year").getAttribute("aria-valuenow")), figures: parseInt(big, 10) * (/BCE/.test(big) ? -1 : 1), names: statesOf(window.__map), borders: mapController.globe.holds(y) ? y : "another year" };
  });
}
