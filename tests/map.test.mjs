/**
 * Tests in a real browser, against the app as it is in src/.
 *
 *   npm test
 *
 * Each one stands for a mistake that was once on the live site.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";
import { createServer } from "vite";

let server, browser, url;
before(async () => {
  server = await createServer({ server: { port: 0, host: "127.0.0.1" }, logLevel: "error" });
  await server.listen();
  url = `http://127.0.0.1:${server.httpServer.address().port}/`;
  const own = "/opt/pw-browsers/chromium";
  browser = await chromium.launch({ executablePath: process.env.CHROME ?? (existsSync(own) ? own : undefined), args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
}, { timeout: 60_000 });
after(async () => { await browser?.close(); await server?.close(); });

/** Only our own files: these tests are about our code, not about somebody else's server. */
async function page(setup, arg) {
  const c = await browser.newContext({ viewport: { width: 900, height: 600 } });
  await c.route((u) => u.hostname !== "127.0.0.1", (r) => r.abort());
  const p = await c.newPage();
  if (setup) await p.addInitScript(setup, arg);
  return p;
}
/** The names of the states whose shapes the map has been given. */
const states = (p) => p.evaluate(async () => {
  const s = window.__map?.getSource("borders");
  return s ? (await s.getData()).features.map((f) => f.properties.NAME) : [];
});
const until = async (f, ok, ms = 20_000) => { let got; for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (ok(got = await f())) return got; return got; };

test("a link opened in a background tab shows its countries once the tab is looked at", { timeout: 60_000 }, async () => {
  // a browser draws nothing for a tab nobody can see: every asked-for frame waits
  const p = await page(() => {
    const real = window.requestAnimationFrame.bind(window), waiting = [];
    let hidden = true;
    window.requestAnimationFrame = (f) => (hidden ? waiting.push(f) : real(f));
    window.look = () => { hidden = false; waiting.splice(0).forEach((f) => real(f)); };
  });
  const borders = p.waitForResponse((r) => /data\/borders\/era_\d+\.json/.test(r.url()));
  await p.goto(`${url}#year=1700&at=20,78,3`);
  await (await borders).finished();
  await p.waitForTimeout(1500); // the borders are here, and the map still is not
  assert.deepEqual(await states(p), [], "the map should not be ready yet, or this tests nothing");
  await p.evaluate(() => window.look());
  const got = await until(() => states(p), (l) => l.length > 0);
  assert.ok(got.includes("Mughal Empire"), `the map of 1700 has ${got.length} states on it`);
  await p.context().close();
});

test("a late picture of the old year never stays on top of the new one", { timeout: 60_000 }, async () => {
  const p = await page();
  await p.goto(`${url}#year=1700&at=20,78,3`);
  await until(() => states(p), (l) => l.length > 0);
  await p.evaluate(() => new Promise((done) => { if (window.__map.loaded()) done(); else window.__map.once("idle", done); }));
  await p.waitForTimeout(500);
  // a busy machine: the frame the fade waits for comes half a second late
  await p.evaluate(() => {
    const m = window.__map, redraw = m._render.bind(m);
    let late = true;
    window.setTimeout(() => { late = false; m.triggerRepaint(); }, 500);
    m._render = (t) => (late ? m : redraw(t));
    window.__atlasSetYear(1900);
  });
  await until(() => states(p), (l) => !l.includes("Mughal Empire"));
  await p.waitForTimeout(2500);
  const left = await p.evaluate(() => Number(getComputedStyle(document.querySelector(".map__fade")).opacity));
  assert.equal(left, 0, "the old map is still lying on top");
  await p.context().close();
});
