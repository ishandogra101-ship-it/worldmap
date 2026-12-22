/** Applies facts/border-fixes.json, and state start dates, to the raw source. */
import pc from "polygon-clipping";
import * as exact from "polyclip-ts";

const grid = (cs) => cs.map((c) => c.map((r) => r.map(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4])));
/** The fast clipper gives up on some rings; the exact one does not. */
function minus(a, b) {
  try { return pc.difference(a, b); } catch { /* try again */ }
  try { return pc.difference(grid(a), grid(b)); } catch { /* and exactly */ }
  return exact.difference(grid(a), grid(b));
}

function both(a, b) {
  try { return pc.intersection(a, b); } catch { /* try again */ }
  try { return pc.intersection(grid(a), grid(b)); } catch { /* and exactly */ }
  return exact.intersection(grid(a), grid(b));
}

const polys = (g) => (!g ? [] : g.type === "Polygon" ? [g.coordinates] : g.coordinates);
const geom = (c) => (c.length === 1 ? { type: "Polygon", coordinates: c[0] } : { type: "MultiPolygon", coordinates: c });
const frame = ([a, b, c, d]) => [[[[a, b], [c, b], [c, d], [a, d], [a, b]]]];
const inRing = ([x, y], r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
const inPoly = (p, c) => inRing(p, c[0]) && !c.slice(1).some((h) => inRing(p, h));
const dist = (p, c) => Math.min(...c[0].map((q) => Math.hypot(q[0] - p[0], q[1] - p[1])));
const box = (cs) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const p of cs) for (const [x, y] of p[0]) { if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; } return [a, b, c, d]; };
const meet = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

export function fixBorders(features, fixes, starts) {
  let list = features;
  const log = [], unused = [];
  const leaf = (f) => f.properties.Type === "POLITY" && !f.properties.Name.startsWith("(");
  const live2 = (f, a, b) => f.properties.FromYear <= b && a <= f.properties.ToYear;
  const live = (f, y) => f.properties.FromYear <= y && y <= f.properties.ToYear;

  /** Give a state its own later (or earlier) shape for a run of years, and take that ground from whoever had it. */
  function borrow({ name, as, wp, shape, from, to, under, box: lim }) {
    const src = list.find((f) => leaf(f) && f.properties.Name === name && live(f, shape));
    if (!src) throw new Error(`no ${name} in ${shape}`);
    let mine = polys(src.geometry);
    if (lim) mine = both(mine, frame(lim));
    if (under) {
      // only fill ground nobody holds, one stretch of years at a time
      const cuts = [...new Set([from, ...list.filter((f) => leaf(f) && live2(f, from, to)).flatMap((f) => [f.properties.FromYear, f.properties.ToYear + 1])])].filter((y) => y >= from && y <= to).sort((a, b) => a - b);
      cuts.forEach((y, i) => {
        const end = (cuts[i + 1] ?? to + 1) - 1, own = list.some((f) => leaf(f) && f.properties.Name === name && live(f, y));
        let free = mine;
        for (const f of list) if (leaf(f) && live(f, y) && meet(box(mine), box(polys(f.geometry)))) free = free.length ? minus(free, polys(f.geometry)) : free;
        if (free.length) list = [...list, { ...src, geometry: geom(free), properties: { ...src.properties, Name: as ?? name, FromYear: y, ToYear: end } }];
        void own;
      });
      return;
    }
    const mb = box(mine);
    const out = [];
    for (const f of list) {
      const p = f.properties;
      if (!leaf(f) || p.ToYear < from || p.FromYear > to) { out.push(f); continue; }
      const cs = polys(f.geometry);
      if (!meet(mb, box(cs))) { out.push(f); continue; }
      const rest = cs.flatMap((c) => (meet(mb, box([c])) ? minus([c], mine) : [c]));
      if (p.FromYear < from) out.push({ ...f, properties: { ...p, ToYear: from - 1 } });
      if (rest.length && p.Name !== name) out.push({ ...f, geometry: geom(rest), properties: { ...p, FromYear: Math.max(p.FromYear, from), ToYear: Math.min(p.ToYear, to) } });
      if (p.ToYear > to) out.push({ ...f, properties: { ...p, FromYear: to + 1 } });
    }
    out.push({ ...src, geometry: geom(mine), properties: { ...src.properties, Name: as ?? name, Wikipedia: wp ?? src.properties.Wikipedia, FromYear: from, ToYear: to, MemberOf: "" } });
    list = out;
  }

  /** The source lumps colonies together. Name the part of the lump that lies inside a country's own outline. */
  function carve({ name, inside, outline, as, wp, whole, from, to, box: lim }) {
    const src = outline ? { geometry: { type: "Polygon", coordinates: [outline] } } : list.find((f) => leaf(f) && f.properties.Name === inside.name && live(f, inside.shape));
    if (!src) throw new Error(`no ${inside.name} in ${inside.shape}`);
    let mine = polys(src.geometry);
    if (lim) { const [a, b, c, d] = lim; mine = both(mine, frame([a, b, c, d])); }
    const mb = box(mine), out = []; let n = 0;
    for (const f of list) {
      const p = f.properties;
      if (!leaf(f) || p.Name !== name || p.ToYear < from || p.FromYear > to) { out.push(f); continue; }
      const cs = polys(f.geometry), near = cs.filter((c) => meet(mb, box([c]))), far = cs.filter((c) => !near.includes(c));
      const hit = near.flatMap((c) => both([c], mine));
      if (!hit.length) { out.push(f); continue; }
      n++;
      const rest = [...far, ...near.flatMap((c) => minus([c], mine))];
      const lo = Math.max(p.FromYear, from), hi = Math.min(p.ToYear, to);
      if (p.FromYear < lo) out.push({ ...f, properties: { ...p, ToYear: lo - 1 } });
      if (p.ToYear > hi) out.push({ ...f, properties: { ...p, FromYear: hi + 1 } });
      out.push({ ...f, geometry: geom(hit), properties: { ...p, Name: as, Wikipedia: wp ?? as, MemberOf: whole ?? p.MemberOf, FromYear: lo, ToYear: hi } });
      if (rest.length) out.push({ ...f, geometry: geom(rest), properties: { ...p, FromYear: lo, ToYear: hi } });
    }
    if (!n) unused.push(`carve ${as} from ${name}`);
    list = out;
    log.push(`${as} ${from}-${to} named within ${name} (${n})`);
  }

  for (const b of fixes.borrow) { borrow(b); log.push(`${b.as ?? b.name} ${b.from}-${b.to}`); }

  for (const c of fixes.carve) carve(c);

  for (const r of fixes.rename) {
    let n = 0;
    list = list.flatMap((f) => {
      const p = f.properties;
      if (p.Name !== r.name || p.FromYear > (r.to ?? 9999) || p.ToYear < (r.from ?? -9999)) return [f];
      const named = { ...p, Name: r.as, Wikipedia: r.wp ?? p.Wikipedia, MemberOf: "" };
      const lo = Math.max(p.FromYear, r.from ?? -9999), hi = Math.min(p.ToYear, r.to ?? 9999);
      const rest = [];
      if (p.FromYear < lo) rest.push({ ...f, properties: { ...p, ToYear: lo - 1 } });
      if (p.ToYear > hi) rest.push({ ...f, properties: { ...p, FromYear: hi + 1 } });
      const cs = polys(f.geometry);
      if (!r.at) { n++; return [...rest, { ...f, properties: { ...named, FromYear: lo, ToYear: hi } }]; }
      // whole islands or detached pieces around the point, not the entire state
      const hit = cs.filter((c) => inPoly(r.at, c) || dist(r.at, c) < (r.within ?? 1.6));
      if (!hit.length) return [f];
      n++;
      const others = cs.filter((c) => !hit.includes(c));
      return [...rest, { ...f, geometry: geom(hit), properties: { ...named, FromYear: lo, ToYear: hi } },
        ...(others.length ? [{ ...f, geometry: geom(others), properties: { ...p, FromYear: lo, ToYear: hi } }] : [])];
    });
    if (!n) unused.push(`rename ${r.name} -> ${r.as}`);
    log.push(`${r.name} -> ${r.as} (${n})`);
  }

  for (const m of fixes.memberOf) {
    list = list.flatMap((f) => {
      const p = f.properties;
      if (p.Name !== m.name || !live2(f, m.from, m.to)) return [f];
      const lo = Math.max(p.FromYear, m.from), hi = Math.min(p.ToYear, m.to);
      const out = [{ ...f, properties: { ...p, FromYear: lo, ToYear: hi, MemberOf: m.whole } }];
      if (p.FromYear < lo) out.push({ ...f, properties: { ...p, ToYear: lo - 1 } });
      if (p.ToYear > hi) out.push({ ...f, properties: { ...p, FromYear: hi + 1 } });
      return out;
    });
  }

  // The source samples every few years, so some states start one to four years
  // late. Move the start to the recorded year of independence.
  const holder = (pt, y) => {
    const c = list.filter((f) => leaf(f) && live(f, y)).map((f) => ({ f, d: polys(f.geometry).some((q) => inPoly(pt, q)) ? 0 : Math.min(...polys(f.geometry).map((q) => dist(pt, q))) }));
    c.sort((a, b) => a.d - b.d);
    return c[0] && c[0].d < 0.15 ? c[0].f : null;
  };
  for (const [state, y0, lng, lat] of starts) {
    if (y0 < 1900 || fixes.keepStart[state]) continue;
    const settled = holder([lng, lat], y0 + 5);
    if (!settled) continue;
    const name = settled.properties.Name;
    if (holder([lng, lat], y0)?.properties.Name === name) continue;
    // already on the map elsewhere, so this is that state moving in, not beginning
    if (list.some((f) => f.properties.Name === name && live(f, y0))) continue;
    let first = null;
    for (let y = y0 + 1; y <= y0 + 5; y++) if (holder([lng, lat], y)?.properties.Name === name) { first = y; break; }
    if (first === null) continue;
    borrow({ name, shape: first, from: y0, to: first - 1 });
    log.push(`${name} starts ${y0}, not ${first} (${state})`);
  }
  // a correction that no longer applies means the source changed; look at it
  if (unused.length) throw new Error(`corrections that matched nothing: ${unused.join("; ")}`);
  return { features: list, log };
}
