import type { Map as GLMap } from "maplibre-gl";
import type { Box } from "./exact";

/** How to look from every pixel into the world, where the Earth is a ball of size 1 seen from above the middle of the map. */
export interface Rays {
  eye: number[]; mid: number[]; right: number[]; up: number[];
  /** from that view back to the Earth's own axes */
  turn: number[];
  /** the radius of the globe on the screen, in pixels */
  scale: number;
  /** the part of the world on screen, or null if that is a whole side of the globe */
  view: Box | null;
}

/** A four by four matrix turned round, in doubles: close in, the numbers of the graphics card are too coarse for it. */
function invert(a: number[]): number[] {
  const [b, c, d, e, f, g, h, i, j, k, l, m, n, p, q, r] = a;
  const A = b * g - c * f, B = b * h - d * f, C = b * i - e * f, D = c * h - d * g, E = c * i - e * g, F = d * i - e * h, G = j * p - k * n, H = j * q - l * n, I = j * r - m * n, J = k * q - l * p, K = k * r - m * p, L = l * r - m * q;
  const z = 1 / (A * L - B * K + C * J + D * I - E * H + F * G);
  return [
    (g * L - h * K + i * J) * z, (d * K - c * L - e * J) * z, (p * F - q * E + r * D) * z, (l * E - k * F - m * D) * z,
    (h * I - f * L - i * H) * z, (b * L - d * I + e * H) * z, (q * C - n * F - r * B) * z, (j * F - l * C + m * B) * z,
    (f * K - g * I + i * G) * z, (c * I - b * K - e * G) * z, (n * E - p * C + r * A) * z, (k * C - j * E - m * A) * z,
    (g * H - f * J - h * G) * z, (b * J - c * H + d * G) * z, (p * B - n * D - q * A) * z, (j * D - k * B + l * A) * z,
  ];
}

const rad = Math.PI / 180;

export function rays(map: GLMap, matrix: number[]): Rays {
  const inv = invert(Array.from(matrix)), c = map.getCenter(), l = c.lng * rad, a = c.lat * rad;
  const sl = Math.sin(l), cl = Math.cos(l), sa = Math.sin(a), ca = Math.cos(a);
  const turn = [cl, 0, -sl, -sl * sa, ca, -cl * sa, sl * ca, sa, cl * ca];
  const local = (p: number[]) => [0, 1, 2].map((i) => turn[i * 3] * p[0] + turn[i * 3 + 1] * p[1] + turn[i * 3 + 2] * p[2]);
  const at = (x: number, y: number, z: number) => { const o = [0, 1, 2, 3].map((i) => inv[i] * x + inv[4 + i] * y + inv[8 + i] * z + inv[12 + i]); return local([o[0] / o[3], o[1] / o[3], o[2] / o[3]]); };
  // where the lines through the near and the far plane meet
  const n0 = at(0, 0, -1), f0 = at(0, 0, 1), n1 = at(1, 0, -1), f1 = at(1, 0, 1);
  const d0 = f0.map((v, i) => v - n0[i]), d1 = f1.map((v, i) => v - n1[i]);
  const dot = (p: number[], q: number[]) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], w = n0.map((v, i) => v - n1[i]);
  const A = dot(d0, d0), B = dot(d0, d1), C = dot(d1, d1), D = dot(d0, w), E = dot(d1, w), s = (B * E - C * D) / (A * C - B * B);
  const eye = n0.map((v, i) => v + d0[i] * s);
  const mid = f0.map((v, i) => v - eye[i]), size = Math.hypot(...mid);
  const right = f1.map((v, i) => (v - eye[i] - mid[i]) / size), up = at(0, 1, 1).map((v, i) => (v - eye[i] - mid[i]) / size);
  for (let i = 0; i < 3; i++) mid[i] /= size;
  const scale = (512 * 2 ** map.getZoom()) / (2 * Math.PI) / ca;

  let view: Box | null = null, w0 = 999, e0 = -999, s0 = 90, n00 = -90, missed = 0;
  const K = 8;
  for (let i = 0; i <= K; i++) for (let j = 0; j <= K; j++) {
    const x = (i / K) * 2 - 1, y = (j / K) * 2 - 1, d = mid.map((v, k) => v + right[k] * x + up[k] * y), len = Math.hypot(...d);
    for (let k = 0; k < 3; k++) d[k] /= len;
    const t = -dot(eye, d), near = eye.map((v, k) => v + d[k] * t), r = dot(near, near);
    if (r > 1) { missed++; continue; }
    const h = Math.sqrt(1 - r), p = near.map((v, k) => v - d[k] * h);
    // east and north of the middle, straight from this view
    const lat = Math.asin(Math.max(-1, Math.min(1, p[1] * ca + p[2] * sa))) / rad, lng = Math.atan2(p[0], p[2] * ca - p[1] * sa) / rad;
    w0 = Math.min(w0, lng); e0 = Math.max(e0, lng); s0 = Math.min(s0, lat); n00 = Math.max(n00, lat);
  }
  if (e0 > w0) {
    // with a pole in sight every longitude is
    const pole = (z: number) => { const p = [0, ca * z, sa * z], m = [0, 1, 2].map((k) => p[k] - eye[k]), depth = dot(m, mid) / dot(mid, mid); return p[2] > 1 / Math.max(1.0001, Math.hypot(...eye)) && Math.abs(dot(m, right) / dot(right, right) / depth) < 1.05 && Math.abs(dot(m, up) / dot(up, up) / depth) < 1.05; };
    const north = pole(1), south = pole(-1);
    if (missed) { const more = 4; w0 -= more; e0 += more; s0 -= more; n00 += more; }
    if (north) n00 = 90; if (south) s0 = -90;
    view = north || south || e0 - w0 > 300 ? [-180, Math.max(-90, s0), 360, Math.min(90, n00) - Math.max(-90, s0)] : [c.lng + w0, Math.max(-90, s0), e0 - w0, Math.min(90, n00) - Math.max(-90, s0)];
  }
  return { eye, mid, right, up, turn, scale, view };
}
