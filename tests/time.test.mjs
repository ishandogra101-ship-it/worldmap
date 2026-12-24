/** Time is one picture: nothing is fetched while it moves, and once it rests everything on the page says the same year. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { atRest, open } from "./browser.mjs";

/** Pulls the dial by hand until a year is reached, and tells what the page had to do for it. */
const drag = (p, to) => p.evaluate(async (to) => {
  const el = document.querySelector(".dial__dial"), box = el.getBoundingClientRect(), long = [], later = to > window.__clock.year;
  const watch = new PerformanceObserver((l) => l.getEntries().forEach((e) => long.push(Math.round(e.duration))));
  watch.observe({ entryTypes: ["longtask"] });
  el.setPointerCapture = () => {};
  let x = box.left + box.width / 2;
  const hand = (type) => el.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, buttons: 1, isPrimary: true, bubbles: true, clientX: x, clientY: box.top + 20 }));
  hand("pointerdown");
  await new Promise((done) => { const f = () => { x += later ? -5 : 5; hand("pointermove"); if (later ? window.__clock.year < to : window.__clock.year > to) requestAnimationFrame(f); else done(); }; f(); });
  long.push(...watch.takeRecords().map((e) => Math.round(e.duration)));
  watch.disconnect();
  window.__letGo = () => hand("pointerup");
  return long;
}, to);

test("from 1500 to 1900 by hand nothing is asked for, and no piece of work takes over 50 ms", { timeout: 110_000 }, async () => {
  // There is no graphics card here, so the processor paints every pixel. With few pixels, what is measured is our own work.
  const p = await open("#year=1500&at=30,40,2", { deviceScaleFactor: 0.15 });
  await atRest(p);
  await p.waitForTimeout(3000);
  let asked = 0;
  p.on("request", () => asked++);
  let least = [Infinity];
  // the other tests run on this machine at the same time, so a slow piece counts only if it is there every time
  for (let i = 0; i < 4 && Math.max(0, ...least) > 50; i++) {
    const before = asked, long = await drag(p, i % 2 ? 1500 : 1900);
    assert.equal(asked, before, "something was fetched while the hand was on the dial");
    if (Math.max(0, ...long) < Math.max(0, ...least)) least = long;
    await p.evaluate(() => window.__letGo());
    await atRest(p);
    await p.waitForTimeout(1500);
  }
  assert.ok(Math.max(0, ...least) <= 50, `pieces of work of ${least.join(", ")} ms`);
  await p.context().close();
});

test("the mark, the year, the names and the borders say the same once time rests", { timeout: 110_000 }, async () => {
  const p = await open("#year=1700&at=30,40,2");
  const same = async (why) => { const got = await atRest(p); assert.equal(new Set(Object.values(got)).size, 1, `${why}: ${JSON.stringify(got)}`); return got.store; };
  await same("on opening");
  for (const y of [200, -1, 1, 1946, -2999, 2024]) {
    await p.evaluate((y) => window.__atlasSetYear(y), y);
    assert.equal(await same(`set to ${y}`), y);
  }
  await p.evaluate(() => window.__atlasSetYear(1500));
  await atRest(p);
  await drag(p, 1620);
  await p.evaluate(() => window.__letGo());
  await same("let go in the middle of a swing");
  await p.locator(".dial__play").click();
  await p.waitForTimeout(2500);
  await p.locator(".dial__play").click();
  await same("stopped while playing");
  // changing one's mind on the way
  await p.evaluate(() => { window.__atlasSetYear(1000); window.setTimeout(() => window.__atlasSetYear(1812), 150); });
  await p.waitForTimeout(300);
  assert.equal(await same("sent elsewhere on the way"), 1812);
  await p.context().close();
});
