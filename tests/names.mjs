import assert from "node:assert/strict";
import { test } from "node:test";
import { atRest, open } from "./browser.mjs";

const over = () => {
  const box = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, is: (el.textContent || el.className).slice(0, 40), el }; };
  const seen = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e); if (Number(c.opacity) < 0.05 || c.display === "none" || c.visibility === "hidden") return false; } return el.getBoundingClientRect().width > 0; };
  // the letters themselves: a button can be wider than what is written in it
  const names = [...document.querySelectorAll(".ov-label, .ov-marker__name, .ov-sea")].filter((el) => el.textContent && seen(el)).map(box);
  const fixed = [...document.querySelectorAll(".search, .looks, .dial__years, .dial__dial, .zoom, .games > *")].filter(seen).map(box);
  const hit = (a, b) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > 2 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 2;
  const out = [];
  names.forEach((a, i) => { for (const b of [...fixed, ...names.slice(i + 1)]) if (hit(a, b)) out.push(`${a.is} over ${b.is}`); });
  return { names: names.length, out };
};

/** One size of screen, both looks, five years. Each size is a file of its own, so that they run side by side. */
export const names = (width, height) =>
  test(`at ${width} by ${height} no name lies over the search box, the switch, the dial or another name`, { timeout: 115_000 }, async () => {
    const p = await open("#year=200&at=24,58,2", { viewport: { width, height }, ...(width < 500 ? { isMobile: true, hasTouch: true } : {}) });
    for (const look of ["Satellite", "Atlas"]) {
      await p.locator(".looks button", { hasText: look }).click();
      for (const y of look === "Satellite" ? [200, 1200, 1700, 1900, 2000] : [2000, 1900, 1700, 1200, 200]) {
        await p.evaluate((y) => window.__atlasSetYear(y), y);
        await atRest(p);
        await p.waitForTimeout(900); // the old names have faded
        const got = await p.evaluate(over);
        assert.ok(got.names > 2, `${look}, ${y}: only ${got.names} names`);
        assert.deepEqual(got.out, [], `${look}, ${y}`);
      }
    }
    await p.context().close();
  });
