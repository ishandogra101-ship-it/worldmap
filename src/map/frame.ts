import maplibregl, { type Map as GLMap, type PaddingOptions, type PointLike } from "maplibre-gl";

/** The panels that push the globe aside. */
const PUSHES = ".sheet, .story";
const rad = Math.PI / 180;
/** The phone held upright. The same line as in index.css. */
export const PHONE = "(max-width: 760px)";
/** How far the camera is from the globe, in heights of the window. It follows from the width of MapLibre's view. */
const EYE = 1.5;

interface Room { l: number; t: number; r: number; b: number }

/** The part of the screen that nothing covers. */
function room(): Room {
  const W = window.innerWidth, H = window.innerHeight, o: Room = { l: 0, t: 0, r: W, b: H };
  // a page that covers the whole screen says for itself where the globe goes
  const hole = document.querySelector(".meet__window")?.getBoundingClientRect();
  if (hole && hole.width > 40 && hole.height > 40) return { l: hole.left, t: hole.top, r: hole.right, b: hole.bottom };
  // where a panel will stand, and not where it is while it slides in
  for (const el of document.querySelectorAll<HTMLElement>(PUSHES)) {
    if (!el.offsetWidth) continue;
    if (el.offsetWidth > W * 0.7) { if (el.offsetTop > H * 0.3) o.b = Math.min(o.b, el.offsetTop); }
    else o.r = Math.min(o.r, el.offsetLeft);
  }
  return o;
}

/** Where the globe stands when all of it is seen: its middle and its radius, in pixels of the window. */
function stand(): { x: number; y: number; r: number } {
  const W = window.innerWidth, H = window.innerHeight, o = room(), x = (o.l + o.r) / 2;
  if (document.querySelector(".meet__window")) return { x, y: (o.t + o.b) / 2, r: Math.max(40, Math.min((o.r - o.l) * 0.47, (o.b - o.t) * 0.47)) };
  if (window.matchMedia(PHONE).matches) return { x, y: o.b < H ? o.b * 0.54 : H * 0.47, r: Math.min(W * 0.485, H * 0.36) };
  return { x, y: H * 0.455, r: Math.min(H * 0.405, W * 0.36, (o.r - o.l) * 0.45) };
}

/** Padding, not an offset: the globe then also spins round its own middle when it is dragged. */
export function padding(): PaddingOptions {
  const W = window.innerWidth, H = window.innerHeight, { x, y } = stand();
  return { left: Math.max(0, 2 * x - W), right: Math.max(0, W - 2 * x), top: Math.max(0, 2 * y - H), bottom: Math.max(0, H - 2 * y) };
}

/** The zoom at which the whole globe is in sight. Its rim is further off than its face, so it looks smaller than it is. */
export function homeZoom(lat: number): number {
  const R = stand().r, eye = EYE * window.innerHeight, r = (R * R) / eye + Math.hypot((R * R) / eye, R);
  return Math.log2((r * 2 * Math.PI) / 512 * Math.cos(lat * rad));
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

/** How much a place faces the reader: 1 is straight on, 0 is the rim of the globe or behind it. */
export function face(map: GLMap, lng: number, lat: number): number {
  const c = map.getCenter();
  const cos = Math.sin(lat * rad) * Math.sin(c.lat * rad) + Math.cos(lat * rad) * Math.cos(c.lat * rad) * Math.cos((lng - c.lng) * rad);
  return cos > 0 && !map.transform.isLocationOccluded(new maplibregl.LngLat(lng, lat)) ? cos : 0;
}

/** Whether a place is not so near the edge of the globe that its name would hang in the sky. */
export const facing = (map: GLMap, lng: number, lat: number, least = 0.42): boolean => face(map, lng, lat) > least;

/** Whether a spot on the screen is on the globe, and not in the sky beside it. */
export function onGlobe(map: GLMap, point: PointLike): boolean {
  const p = maplibregl.Point.convert(point as [number, number]), q = map.project(map.unproject(p));
  return Math.hypot(p.x - q.x, p.y - q.y) < 2;
}
