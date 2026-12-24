import maplibregl, { type Map as GLMap, type PaddingOptions, type PointLike } from "maplibre-gl";

/** Panels that push the globe aside. What is only laid over its edge does not. */
const PUSHES = ".sheet, .story, .here";
const rad = Math.PI / 180;

interface Room { l: number; t: number; r: number; b: number }

/** The part of the screen that nothing covers. */
function room(): Room {
  const W = window.innerWidth, H = window.innerHeight;
  const bar = document.querySelector(".top__name")?.getBoundingClientRect(), line = document.querySelector(".timeline")?.getBoundingClientRect();
  const o: Room = { l: 0, t: bar ? bar.bottom + 10 : 0, r: W, b: line?.height ? line.top : H };
  // a page that covers the whole screen says for itself where the globe goes
  const hole = document.querySelector(".meet__window")?.getBoundingClientRect();
  if (hole && hole.width > 40 && hole.height > 40) return { l: hole.left, t: hole.top, r: hole.right, b: hole.bottom };
  for (const el of document.querySelectorAll(PUSHES)) {
    const q = el.getBoundingClientRect();
    if (!q.width || !q.height) continue;
    if (q.width > W * 0.7) { if (q.top > H * 0.3) o.b = Math.min(o.b, q.top); }
    else if (q.left + q.width / 2 > W / 2) o.r = Math.min(o.r, q.left);
    else o.l = Math.max(o.l, q.right);
  }
  if (o.b - o.t < 120) o.t = 0;
  return o;
}

/** Padding, not an offset: the globe then also spins round its own middle when it is dragged. */
export function padding(): PaddingOptions {
  const o = room();
  return { left: o.l, right: window.innerWidth - o.r, top: o.t, bottom: window.innerHeight - o.b };
}

/** The zoom at which the whole globe just fits the free part of the screen. */
export function homeZoom(lat: number): number {
  const o = room(), across = Math.min((o.r - o.l) * 0.95, (o.b - o.t) * 0.97);
  return Math.log2((Math.max(across, 180) * Math.PI) / 512 / Math.cos(lat * rad));
}

/** A place as it looks from above another: across, up, and how much it faces the reader (1 is straight on, 0 is the rim). */
function seen([x, y]: [number, number], [cx, cy]: [number, number]): [number, number, number] {
  const a = y * rad, c = cy * rad, d = (x - cx) * rad;
  return [Math.cos(a) * Math.sin(d), Math.cos(c) * Math.sin(a) - Math.sin(c) * Math.cos(a) * Math.cos(d), Math.sin(c) * Math.sin(a) + Math.cos(c) * Math.cos(a) * Math.cos(d)];
}

/**
 * Where to stand to see two places at once, and how near. Never over a pole, where the map has nothing to show.
 * If they are on opposite sides of the world the second one, the light, is the one to keep in view.
 */
export function between(a: [number, number], b: [number, number], fill = 0.66): { center: [number, number]; zoom: number } {
  let center = b, best = -Infinity;
  for (let lat = -40; lat <= 45; lat += 2.5) for (let lng = -180; lng < 180; lng += 2.5) {
    const p = seen(a, [lng, lat])[2], q = seen(b, [lng, lat])[2];
    if (q < 0.5) continue;
    // both well on the globe, or else the light in good view and the other as near the rim as it gets
    const good = (p > 0.25 ? 2 + Math.min(p, q) : p + Math.min(q, 0.75)) - 0.004 * Math.max(0, Math.abs(lat) - 25);
    if (good > best) { best = good; center = [lng, lat]; }
  }
  const o = room(), eye = window.innerHeight * 1.5, places = [a, b].map((p) => seen(p, center)).filter((p) => p[2] > 0.25);
  const fits = (z: number) => places.every(([x, y, face]) => {
    const r = (512 * 2 ** z) / (2 * Math.PI * Math.cos(center[1] * rad)), s = (eye * r) / (eye + r * (1 - face));
    return s * Math.abs(x) < ((o.r - o.l) * fill) / 2 && s * Math.abs(y) < ((o.b - o.t) * fill) / 2;
  });
  let zoom = 0.2;
  while (zoom < 4.5 && fits(zoom + 0.05)) zoom += 0.05;
  return { center, zoom };
}

/** Whether a place faces the reader, and is not so near the edge of the globe that its name would hang in the sky. */
export function facing(map: GLMap, lng: number, lat: number, least = 0.42): boolean {
  const c = map.getCenter();
  const cos = Math.sin(lat * rad) * Math.sin(c.lat * rad) + Math.cos(lat * rad) * Math.cos(c.lat * rad) * Math.cos((lng - c.lng) * rad);
  return cos > least && !map.transform.isLocationOccluded(new maplibregl.LngLat(lng, lat));
}

/** Whether a spot on the screen is on the globe, and not in the sky beside it. */
export function onGlobe(map: GLMap, point: PointLike): boolean {
  const p = maplibregl.Point.convert(point as [number, number]), q = map.project(map.unproject(p));
  return Math.hypot(p.x - q.x, p.y - q.y) < 2;
}
