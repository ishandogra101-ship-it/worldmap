/** What every test here needs: the app as it is in src/, in a real browser. */
import { existsSync } from "node:fs";
import { after, before } from "node:test";
import { chromium } from "playwright-core";
import { createServer } from "vite";

let server, browser;
export let url;
before(async () => {
  server = await createServer({ server: { port: 0, host: "127.0.0.1" }, logLevel: "error" });
  await server.listen();
  url = `http://127.0.0.1:${server.httpServer.address().port}/`;
  const own = "/opt/pw-browsers/chromium";
  browser = await chromium.launch({ executablePath: process.env.CHROME ?? (existsSync(own) ? own : undefined), args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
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
/** The names of the states whose shapes the map has been given. */
export const states = (p) => p.evaluate(async () => {
  const s = window.__map?.getSource("borders");
  return s ? (await s.getData()).features.map((f) => f.properties.NAME) : [];
});
export const until = async (f, ok, ms = 20_000) => { let got; for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (ok(got = await f())) return got; return got; };
