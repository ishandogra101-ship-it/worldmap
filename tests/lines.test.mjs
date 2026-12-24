/** Close by, a border is a smooth line without gaps, and not steps or dashes. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { atRest, open } from "./browser.mjs";

/**
 * Walks along every edge that two states of the year share, wherever the colour to its left
 * is another than the colour to its right: there must be a line, darker than both. Returns
 * how much of the way has one, and how long the longest stretch without one is.
 */
const walk = async ([shot, year]) => {
  const { loadManifest, nearestSnapshot } = await import("/src/data/snapshots.ts"), { loadSnapshot, outerRings } = await import("/src/map/borders.ts");
  const img = await createImageBitmap(await (await fetch(shot)).blob()), c = new OffscreenCanvas(img.width, img.height).getContext("2d");
  c.drawImage(img, 0, 0);
  const { data } = c.getImageData(0, 0, img.width, img.height), W = img.width, H = img.height, k = W / innerWidth;
  const paint = (x, y) => { const i = (Math.round(y * k) * W + Math.round(x * k)) * 4; return [data[i], data[i + 1], data[i + 2]]; };
  const blue = ([r, g, b]) => b > r + 14 && b > g + 6, apart = (p, q) => Math.max(...p.map((v, i) => Math.abs(v - q[i])));
  const light = (x, y) => { const i = (Math.round(y * k) * W + Math.round(x * k)) * 4; return (data[i] * 3 + data[i + 1] * 6 + data[i + 2]) / 10; };
  // this close the globe draws the fine outlines
  const { fc } = await loadSnapshot(nearestSnapshot(await loadManifest(), year).file.replace(".json", "_detail.json")), seen = new Map(), m = window.__map;
  const rings = fc.features.flatMap((f) => outerRings(f.geometry)), missed = [];
  for (const r of rings) for (let i = 1; i < r.length; i++) { const key = [r[i - 1], r[i]].map(String).sort().join(" "); seen.set(key, (seen.get(key) ?? 0) + 1); }
  let steps = 0, found = 0, gap = 0, worst = 0;
  for (const r of rings) for (let i = 1; i < r.length; i++) {
    if (seen.get([r[i - 1], r[i]].map(String).sort().join(" ")) < 2) { gap = 0; continue; }
    const a = m.project(r[i - 1]), b = m.project(r[i]), long = Math.hypot(b.x - a.x, b.y - a.y);
    if (long < 0.01) continue;
    const nx = (a.y - b.y) / long, ny = (b.x - a.x) / long;
    for (let t = 0; t < long; t += 2) {
      const x = a.x + ((b.x - a.x) * t) / long, y = a.y + ((b.y - a.y) * t) / long;
      if (x < 20 || y < 20 || x > innerWidth - 20 || y > H / k - 20) { gap = 0; continue; }
      const left = paint(x + nx * 5, y + ny * 5), right = paint(x - nx * 5, y - ny * 5);
      if (blue(left) || blue(right) || apart(left, right) < 24) { gap = 0; continue; } // water, or the same colour: there is nothing to part
      // where the file leaves slivers between two states the line runs beside this edge, but never far from it
      const row = Array.from({ length: 33 }, (_, i) => light(x + nx * (i - 16), y + ny * (i - 16)));
      const line = row.some((on, i) => i >= 8 && i <= 24 && Math.min(Math.max(...row.slice(i - 8, i)), Math.max(...row.slice(i + 1, i + 9))) - on > 4);
      steps++;
      if (line) { found++; gap = 0; } else { gap += 2; worst = Math.max(worst, gap); if (gap > 8) missed.push([Math.round(x), Math.round(y)]); }
    }
  }
  return { steps, share: found / steps, worst, missed: missed.slice(0, 20) };
};

for (const [where, at] of [["India", "23,78,5"], ["Germany", "51,10.5,5"]]) {
  test(`over ${where} in 1700 at zoom 5`, { timeout: 100_000 }, async () => {
    const p = await open(`#year=1700&at=${at}`, { viewport: { width: 1000, height: 700 } }, () => localStorage.setItem("atlas.look", "atlas"));
    await atRest(p);
    await p.addStyleTag({ content: "body * { visibility: hidden } .maplibregl-canvas { visibility: visible }" });
    await p.waitForTimeout(3000);
    await p.screenshot({ path: `${process.env.SHOTS ?? "/dev/null"}` === "/dev/null" ? undefined : `${process.env.SHOTS}/lines-${where}.png` });
    const shot = `data:image/png;base64,${(await p.screenshot()).toString("base64")}`, got = await p.evaluate(walk, [shot, 1700]);
    console.log(where, JSON.stringify(got));
    assert.ok(got.steps > 200, `only ${got.steps} places to look at`);
    assert.ok(got.share > 0.97, `${Math.round(got.share * 100)}% of the borders has a line`);
    assert.ok(got.worst < 14, `a gap of ${got.worst} pixels`);
    await p.context().close();
  });
}
