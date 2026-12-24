import maplibregl, { type Map as GLMap, type PaddingOptions, type PointLike } from "maplibre-gl";

/** Panels that push the globe aside. What is only laid over its edge does not. */
const PUSHES = ".sheet, .story, .game, .here";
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
  // on a phone held upright the opening words cover the lower half of the map
  const words = document.querySelector(".opening")?.getBoundingClientRect();
  if (words && words.width > W * 0.7 && words.top > H * 0.25) o.b = Math.min(o.b, words.top);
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

/** Where to stand to see two places at once, and how near. */
export function between(a: [number, number], b: [number, number], fill = 0.66): { center: [number, number]; zoom: number } {
  const v = ([x, y]: [number, number]) => [Math.cos(y * rad) * Math.cos(x * rad), Math.cos(y * rad) * Math.sin(x * rad), Math.sin(y * rad)];
  const p = v(a), q = v(b), m = p.map((n, i) => n + q[i]), long = Math.hypot(...m) || 1;
  const lng = Math.atan2(m[1], m[0]), lat = Math.asin(m[2] / long), o = room(), eye = window.innerHeight * 1.5;
  // half the way to each side of the middle, along the screen, down it, and away from the reader
  const across = Math.abs(-Math.sin(lng) * p[0] + Math.cos(lng) * p[1]);
  const down = Math.abs(-Math.sin(lat) * Math.cos(lng) * p[0] - Math.sin(lat) * Math.sin(lng) * p[1] + Math.cos(lat) * p[2]), away = 1 - long / 2;
  const fits = (z: number) => {
    const r = (512 * 2 ** z) / (2 * Math.PI * Math.cos(lat)), s = (eye * r) / (eye + r * away);
    return s * across < ((o.r - o.l) * fill) / 2 && s * down < ((o.b - o.t) * fill) / 2;
  };
  let zoom = 0.2;
  while (zoom < 4.5 && fits(zoom + 0.05)) zoom += 0.05;
  return { center: [lng / rad, lat / rad], zoom };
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
