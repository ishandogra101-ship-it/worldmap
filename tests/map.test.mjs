/**
 * Tests in a real browser, against the app as it is in src/.
 *
 *   npm test
 *
 * Each one stands for a mistake that was once on the live site.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { atRest, open, page, states, until, url } from "./browser.mjs";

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

test("on a busy machine the old year never stays on the globe under the new one", { timeout: 60_000 }, async () => {
  const p = await open("#year=1700&at=20,78,3");
  await atRest(p);
  // every frame of the map waits for half a second
  await p.evaluate(() => {
    const m = window.__map, redraw = m._render.bind(m);
    let late = true;
    window.setTimeout(() => { late = false; m.triggerRepaint(); }, 500);
    m._render = (t) => (late ? m : redraw(t));
    window.__atlasSetYear(1900);
  });
  const got = await atRest(p);
  assert.deepEqual(new Set(Object.values(got)), new Set([1900]), JSON.stringify(got));
  assert.ok(!(await states(p)).includes("Mughal Empire"), "the states of 1700 are still there");
  await p.context().close();
});
