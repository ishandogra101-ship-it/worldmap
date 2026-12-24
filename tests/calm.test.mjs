/**
 * What the app promises: it starts by itself and asks nothing, the year is
 * changed only by the year, and it works without the services it borrows from.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { atRest, open, year } from "./browser.mjs";

const lng = (p) => p.evaluate(() => window.__map.getCenter().lng);

test("the globe turns by itself, stops when touched, and the year stays through every way of moving it", { timeout: 60_000 }, async () => {
  const p = await open();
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
  for (const k of ["Shift+ArrowLeft", "Shift+ArrowRight", "Shift+ArrowUp", "Shift+ArrowDown", "Equal", "Minus"]) await p.keyboard.press(k);
  await p.waitForTimeout(1200);
  assert.equal(await year(p), start, "zooming, or turning the globe with the keyboard, changed the year");
  await p.context().close();
});

test("the year can be dragged, typed and stepped with the keys", { timeout: 60_000 }, async () => {
  const p = await open("#year=117&at=20,60,2");
  const box = await p.locator(".dial__dial").boundingBox(), x = box.x + box.width / 2, y = box.y + 20;
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x - 120, y, { steps: 10 });
  await p.waitForTimeout(400);
  await p.mouse.up();
  const later = (await atRest(p)).store;
  assert.ok(later > 150, `with the marks pulled to the left it went to ${later}`);
  await p.locator(".dial__year").click();
  await p.keyboard.type("500 bc");
  await p.keyboard.press("Enter");
  assert.equal((await atRest(p)).store, -500);
  await p.keyboard.press("ArrowRight");
  assert.equal((await atRest(p)).store, -499);
  await p.keyboard.press("PageDown");
  assert.equal((await atRest(p)).store, -599);
  // there is no year 0
  await p.locator(".dial__year").click();
  await p.keyboard.type("1");
  await p.keyboard.press("Enter");
  await atRest(p);
  await p.keyboard.press("ArrowLeft");
  assert.equal((await atRest(p)).store, -1);
  await p.locator(".dial__year").click();
  await p.keyboard.type("9999");
  await p.keyboard.press("Enter");
  assert.match(await p.locator("#year-help").innerText(), /3000 BCE to 2024/);
  await p.keyboard.press("Escape");
  assert.equal(await year(p), -1);
  await p.context().close();
});

test("without the photograph, terrain and river services our own pictures stay", { timeout: 60_000 }, async () => {
  const p = await open("#year=117&at=42,12.5,6"); // open() lets nothing through but our own files
  await p.waitForTimeout(3000);
  const paint = await p.evaluate(() => ({ shade: window.__map.getPaintProperty("shade", "hillshade-exaggeration"), near: window.__map.getPaintProperty("rivers-near", "line-opacity"), far: window.__map.getPaintProperty("rivers-far", "line-opacity") }));
  assert.equal(paint.shade, 0);
  assert.equal(paint.near, 0);
  assert.notEqual(paint.far, 0, "our own rivers are gone");
  assert.equal((await atRest(p)).borders, 117);
  assert.equal(await p.locator(".trouble").count(), 0);
  await p.context().close();
});

test("nothing moves by itself for someone who asked for less motion", { timeout: 60_000 }, async () => {
  const p = await open("", { reducedMotion: "reduce" });
  const a = await lng(p);
  await p.waitForTimeout(1500);
  assert.equal(await lng(p), a);
  // a new year is simply there
  await p.evaluate(() => window.__atlasSetYear(200));
  assert.equal(await year(p), 200);
  assert.equal(await p.evaluate(() => window.__clock.moving), false);
  await p.context().close();
});
