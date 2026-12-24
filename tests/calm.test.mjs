/**
 * What the app promises: it starts by itself and asks nothing, the year is
 * changed only by the year, and it works without the services it borrows from.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { page, states, until, url } from "./browser.mjs";

const year = (p) => p.evaluate(() => Number(document.querySelector("[role=slider][aria-label=Year]")?.getAttribute("aria-valuenow")));
const lng = (p) => p.evaluate(() => window.__map.getCenter().lng);
const ready = async (p) => { const got = await until(() => states(p), (l) => l.length > 0); assert.ok(got.length > 0, "no states on the map"); };

test("the globe turns by itself, stops when touched, and the year stays through every way of moving it", { timeout: 60_000 }, async () => {
  const p = await page();
  await p.goto(url);
  await ready(p);
  const start = await year(p), a = await lng(p);
  await p.waitForTimeout(2500);
  assert.notEqual(await lng(p), a, "the globe does not turn");
  assert.equal(await p.locator(".sheet, .meet, .palette, .modal").count(), 0, "something opened by itself");
  await p.mouse.move(450, 250);
  await p.mouse.down();
  await p.mouse.move(250, 290, { steps: 12 });
  await p.mouse.up();
  await p.waitForTimeout(2500);
  const b = await lng(p);
  await p.waitForTimeout(1200);
  assert.ok(Math.abs((await lng(p)) - b) < 0.01, "it goes on turning after it was touched");
  assert.equal(await year(p), start, "dragging the globe changed the year");
  await p.mouse.wheel(0, -600);
  await p.waitForTimeout(1200);
  await p.locator(".maplibregl-canvas").focus();
  for (const k of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Equal", "Minus"]) await p.keyboard.press(k);
  await p.waitForTimeout(1200);
  assert.equal(await year(p), start, "zooming or the keyboard on the globe changed the year");
  await p.context().close();
});

test("the year can be dragged, typed and stepped with the keys", { timeout: 60_000 }, async () => {
  const p = await page();
  await p.goto(`${url}#year=117&at=20,60,2`);
  await ready(p);
  const box = await p.locator(".dial__year").boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x + 120, y, { steps: 10 });
  await p.waitForTimeout(200);
  await p.mouse.up();
  const later = await year(p);
  assert.ok(later > 150, `dragged to the right it went to ${later}`);
  await p.locator(".dial__year").click();
  await p.keyboard.type("500 bc");
  await p.keyboard.press("Enter");
  assert.equal(await year(p), -500);
  await p.keyboard.press("ArrowRight");
  assert.equal(await year(p), -499);
  await p.keyboard.press("Shift+ArrowLeft");
  assert.equal(await year(p), -509);
  // there is no year 0
  await p.keyboard.type("1");
  await p.keyboard.press("Enter");
  await p.keyboard.press("ArrowLeft");
  assert.equal(await year(p), -1);
  await p.locator(".dial__year").click();
  await p.keyboard.type("9999");
  await p.keyboard.press("Enter");
  assert.match(await p.locator("#year-help").innerText(), /3000 BCE to 2024/);
  await p.keyboard.press("Escape");
  assert.equal(await year(p), -1);
  await p.context().close();
});

test("without the terrain and river services our own light map stays", { timeout: 60_000 }, async () => {
  const p = await page(); // page() lets nothing through but our own files
  await p.goto(`${url}#year=117&at=42,12.5,6`);
  await ready(p);
  await p.waitForTimeout(3000);
  const paint = await p.evaluate(() => ({ hills: window.__map.getPaintProperty("hills", "raster-opacity"), shade: window.__map.getPaintProperty("shade", "hillshade-exaggeration"), near: window.__map.getPaintProperty("rivers-near", "line-opacity") }));
  assert.ok(paint.hills > 0.5, "the light hills are gone");
  assert.equal(paint.shade, 0);
  assert.equal(paint.near, 0);
  assert.equal(await p.locator(".trouble").count(), 0);
  await p.context().close();
});

test("nothing moves by itself for someone who asked for less motion", { timeout: 60_000 }, async () => {
  const p = await page(undefined, undefined, { reducedMotion: "reduce" });
  await p.goto(url);
  await ready(p);
  const a = await lng(p);
  await p.waitForTimeout(1500);
  assert.equal(await lng(p), a);
  await p.context().close();
});
