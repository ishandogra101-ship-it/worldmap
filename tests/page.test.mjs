/** A state has one page, whichever way leads to it. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { atRest, open, until, year } from "./browser.mjs";

/** What a state's page says, without the years before and after, which belong to the spot that was touched. */
async function said(p, name) {
  await p.waitForFunction((n) => document.querySelector(".sheet__title")?.textContent === n && document.querySelector(".sheet .arc"), name, { timeout: 30_000 });
  const read = () => p.evaluate(() => [document.querySelector(".sheet__title").textContent, document.querySelector(".sheet__sub").textContent, ...[...document.querySelectorAll(".sheet .sheet__section")].map((s) => s.innerText.replace(/\s+/g, " ")).filter((t) => !/^This place/.test(t))]);
  let was = "";
  return JSON.parse(await until(async () => { const now = JSON.stringify(await read()), same = now === was && /Elsewhere/.test(now) && /Alive then/.test(now); was = now; await p.waitForTimeout(700); return same ? now : ""; }, Boolean, 30_000));
}
const seek = async (p, text) => { await p.keyboard.press("Escape"); await p.fill(".search input", text); await p.waitForSelector(`.search__row:has-text("${text}")`); await p.waitForTimeout(600); await p.keyboard.press("Enter"); };

test("a state picked on the map, in search and in Elsewhere opens the same page, and Back returns", { timeout: 110_000 }, async () => {
  const p = await open("#year=1700&at=24,78,3", { viewport: { width: 1280, height: 720 } });
  await atRest(p);
  const at = await p.evaluate(() => { const c = window.__map.project([77, 24]), r = window.__map.getCanvas().getBoundingClientRect(); return [c.x + r.x, c.y + r.y]; });
  await p.mouse.click(...at);
  const map = await said(p, "Mughal Empire");
  await seek(p, "Mughal Empire");
  assert.deepEqual(await said(p, "Mughal Empire"), map, "search opened another page than the map");
  await seek(p, "Ottoman Empire");
  await said(p, "Ottoman Empire");
  await p.locator(".sheet .erow", { hasText: "Mughal Empire" }).click();
  assert.deepEqual(await said(p, "Mughal Empire"), map, "Elsewhere opened another page than the map");
  assert.equal(await year(p), 1700);
  const lng = await until(() => p.evaluate(() => window.__map.getCenter().lng), (x) => x > 60);
  assert.ok(lng > 60 && lng < 95, `the globe did not turn to India: ${lng}`);
  await p.locator(".sheet button", { hasText: "Back" }).click();
  await said(p, "Ottoman Empire");
  // the chart begins and ends with the years in the heading
  const [, sub, held] = map, ends = sub.match(/-?\d+(?: B?CE)?/g);
  assert.ok(ends.every((y) => held.includes(y)), `${sub} | ${held}`);
  await p.context().close();
});

test("South Asia is always there, France and Britain have their rulers, and nobody is said to be where no source puts them", { timeout: 110_000 }, async () => {
  const p = await open("#year=1700&state=Kingdom%20of%20France");
  const france = (await said(p, "Kingdom of France")).join(" | ");
  assert.match(france, /In power.*Louis XIV/);
  assert.match(france, /Elsewhere in 1700.*South Asia/);
  assert.match(france, /born in/);
  await p.evaluate(() => { location.hash = "year=1900&state=United%20Kingdom"; });
  assert.match((await said(p, "United Kingdom")).join(" | "), /In power.*Victoria/);
  // Ravidas is known only to a century, and Anchieta was born on Tenerife and worked in Brazil
  await p.evaluate(() => { location.hash = "year=1581&state=Mughal%20Empire"; });
  await said(p, "Mughal Empire");
  const more = p.locator(".sheet button", { hasText: "Show more" }).first();
  if (await more.count()) await more.click();
  const india = (await said(p, "Mughal Empire")).join(" | ");
  assert.match(india, /In power.*Akbar/);
  assert.doesNotMatch(india, /Ravidas/);
  assert.doesNotMatch(india, /Anchieta/);
  await p.context().close();
});
