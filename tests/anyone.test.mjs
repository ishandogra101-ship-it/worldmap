/** With a keyboard, on a phone, and in a browser that cannot draw the globe. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { atRest, open, page, url, year } from "./browser.mjs";

test("without WebGL2 the page says so plainly", { timeout: 60_000 }, async () => {
  const p = await page(() => { const real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...a) { return kind === "webgl2" ? null : real.call(this, kind, ...a); }; });
  await p.goto(url);
  const says = p.locator(".trouble");
  await says.waitFor({ timeout: 20_000 });
  assert.match(await says.innerText(), /can't draw the map[\s\S]*WebGL2/);
  await p.context().close();
});

test("everything can be reached with the keyboard alone", { timeout: 90_000 }, async () => {
  const p = await open("#year=1700&at=24,78,3", { viewport: { width: 1280, height: 720 } });
  const where = () => p.evaluate(() => { const e = document.activeElement; return `${e.getAttribute("aria-label") ?? e.textContent}`.trim(); });
  const met = [];
  for (let i = 0; i < 60 && !["Atlas", "Year 1700. Type another", "Closer"].every((w) => met.includes(w)); i++) {
    await p.keyboard.press("Tab");
    if (await p.evaluate(() => document.activeElement === document.body)) continue; // past the end, and round again
    const outline = await p.evaluate(() => { const e = document.activeElement, c = getComputedStyle(e), r = e.closest(".search") ? getComputedStyle(e.closest(".search")) : c; return c.outlineStyle !== "none" || c.boxShadow !== "none" || r.outlineStyle !== "none" || r.boxShadow !== "none"; });
    assert.ok(outline, `nothing shows that ${await where()} has the focus`);
    met.push(await where());
  }
  for (const w of ["Atlas", "Year 1700. Type another", "Closer"]) assert.ok(met.includes(w), `Tab never came to ${w}: ${met.join(" | ")}`);
  await p.locator(".search input").focus();
  await p.keyboard.type("Ming Dynasty");
  await p.waitForSelector(".search__row");
  await p.waitForTimeout(600);
  await p.keyboard.press("Enter");
  await p.waitForSelector(".sheet .arc", { timeout: 20_000 });
  await atRest(p);
  const y = await year(p);
  await p.locator(".sheet").focus().catch(() => {});
  await p.keyboard.press("Escape");
  await p.waitForSelector(".sheet", { state: "detached" });
  await p.evaluate(() => document.activeElement?.blur());
  await p.keyboard.press("ArrowRight");
  await atRest(p);
  assert.equal(await year(p), y + 1);
  await p.context().close();
});

test("on a phone the globe fills the width", { timeout: 60_000 }, async () => {
  const p = await open("#year=1700", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await atRest(p);
  const wide = await p.evaluate(() => { const m = window.__map; return (512 * 2 ** m.getZoom()) / Math.PI / Math.cos((m.getCenter().lat * Math.PI) / 180); });
  assert.ok(wide > 390 * 0.94 && wide < 390 * 1.25, `the globe is ${Math.round(wide)} pixels wide on a screen of 390`);
  await p.context().close();
});
