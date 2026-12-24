import { TILE_F, TILE_V } from "./shaders";
import { picture, plain, Program, sized, SPARE, wrap, type GL } from "./gl";
import type { Box } from "./exact";

/** NASA's Blue Marble with relief and sea floor, for coming closer than our own picture can show. It ends at zoom 8. */
const URL_OF = (z: number, x: number, y: number) => `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/${z}/${y}/${x}.jpeg`;
const LAST = 8, FIRST = 4, MOST = 60, KEEP = 160, FADE = 350;

interface Tile { z: number; x: number; y: number; tex: WebGLTexture | null; since: number; used: number; stop: AbortController | null; missed: number; came: ImageBitmap | null }

const lngOf = (x: number, z: number) => (x / 2 ** z) * 360 - 180;
const latOf = (y: number, z: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
const rowOf = (lat: number, z: number) => { const a = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180; return ((1 - Math.asinh(Math.tan(a)) / Math.PI) / 2) * 2 ** z; };

/** Lays the photograph of the part on screen out flat, tile by tile as they come. Tiles that never come leave our own picture showing. */
export class Photo {
  tex: WebGLTexture | null = null;
  box: Box = [0, 0, 1, 1];
  /** how much of the window has come, 0 to 1 */
  cover = 0;
  private w = 0; private h = 0;
  private f: WebGLFramebuffer;
  private p: Program;
  private vao: WebGLVertexArrayObject;
  private tiles = new Map<string, Tile>();
  private want: Tile[] = [];
  private fading = false;
  private dead = false;

  constructor(private gl: GL, private again: () => void) {
    this.f = gl.createFramebuffer()!;
    this.p = new Program(gl, TILE_V, TILE_F);
    this.vao = gl.createVertexArray()!;
  }

  /** `density` is how many pixels of the screen one degree of latitude takes. */
  aim(box: Box, density: number): void {
    const n = Math.log2((density * 360) / 256);
    let z = Math.min(LAST, Math.round(n - 0.2)), x0 = 0, x1 = 0, y0 = 0, y1 = 0;
    for (; z >= FIRST; z--) {
      x0 = Math.floor(((box[0] + 180) / 360) * 2 ** z); x1 = Math.floor(((box[0] + box[2] + 180) / 360) * 2 ** z);
      y0 = Math.floor(rowOf(box[1] + box[3], z)); y1 = Math.min(2 ** z - 1, Math.floor(rowOf(box[1], z)));
      if ((x1 - x0 + 1) * (y1 - y0 + 1) <= MOST) break;
    }
    if (z < FIRST) { this.want = []; return; }
    const old = this.want, now = performance.now();
    this.want = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.want.push(this.get(z, ((x % 2 ** z) + 2 ** z) % 2 ** z, y));
    for (const t of old) if (!this.want.includes(t) && t.stop) { t.stop.abort(); t.stop = null; }
    for (const t of this.want) { t.used = now; if (!t.tex && !t.came && !t.stop && now - t.missed > 20_000) void this.fetch(t); }
    const w = Math.min(2048, Math.ceil((box[2] * Math.cos(((box[1] + box[3] / 2) * Math.PI) / 180) * density) / 256) * 256), h = Math.min(2048, Math.ceil((box[3] * density) / 256) * 256);
    if (w !== this.w || h !== this.h) {
      const gl = this.gl;
      gl.deleteTexture(this.tex);
      this.tex = sized(gl, gl.RGBA8, w, h, true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0);
      this.w = w; this.h = h;
    }
    this.box = box;
    this.draw();
  }

  private get(z: number, x: number, y: number): Tile {
    const key = `${z}/${x}/${y}`;
    let t = this.tiles.get(key);
    if (!t) this.tiles.set(key, (t = { z, x, y, tex: null, since: 0, used: 0, stop: null, missed: -1e9, came: null }));
    return t;
  }

  private async fetch(t: Tile): Promise<void> {
    const stop = (t.stop = new AbortController());
    try {
      const r = await fetch(URL_OF(t.z, t.x, t.y), { signal: stop.signal });
      if (!r.ok) throw new Error(String(r.status));
      t.came = await picture(await r.blob());
      if (this.dead) return;
      t.since = performance.now();
      this.fading = true;
      this.trim();
      this.again();
    } catch { if (!stop.signal.aborted) t.missed = performance.now(); }
    if (t.stop === stop) t.stop = null;
  }

  /** Runs inside a frame, where the map expects its settings to be changed. */
  private hang(t: Tile): void {
    const gl = this.gl, b = t.came!;
    t.came = null;
    t.tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0 + SPARE);
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    plain(gl, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, b));
    wrap(gl, gl.TEXTURE_2D, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    b.close();
  }

  private trim(): void {
    if (this.tiles.size <= KEEP) return;
    const now = [...this.tiles].filter(([, t]) => !this.want.includes(t)).sort((a, b) => a[1].used - b[1].used);
    for (const [k, t] of now.slice(0, this.tiles.size - KEEP)) { this.gl.deleteTexture(t.tex); this.tiles.delete(k); }
  }

  /** Whether tiles are still coming up, so another frame is needed. */
  tick(): boolean {
    if (!this.fading) return false;
    this.fading = this.draw();
    return this.fading;
  }

  private draw(): boolean {
    const gl = this.gl, now = performance.now(), { box } = this, p = this.p;
    if (!this.tex) return false;
    for (const t of this.tiles.values()) if (t.came) this.hang(t);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.f);
    gl.viewport(0, 0, this.w, this.h);
    for (const c of [gl.DEPTH_TEST, gl.STENCIL_TEST, gl.CULL_FACE, gl.SCISSOR_TEST]) gl.disable(c);
    gl.colorMask(true, true, true, true);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(p.p); gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0 + SPARE); gl.uniform1i(p.u("pic"), SPARE);
    gl.uniform4f(p.u("box"), ...box);
    // coarser and finer tiles seen before stand in under the ones still on their way
    const z = this.want[0]?.z ?? 0, list = [...this.tiles.values()].filter((t) => t.tex).sort((a, b) => a.z - b.z);
    let come = 0, moving = false;
    for (const t of [...list.filter((q) => q.z < z), ...this.want.filter((q) => q.tex)]) {
      const w = lngOf(t.x, t.z), n = latOf(t.y, t.z), s = latOf(t.y + 1, t.z), wide = 360 / 2 ** t.z, full = t.z === z && this.want.includes(t);
      const alpha = Math.min(1, (now - t.since) / FADE);
      if (alpha < 1) moving = true;
      if (full) come += alpha;
      for (const turn of [-360, 0, 360]) {
        if (w + turn > box[0] + box[2] || w + wide + turn < box[0] || s > box[1] + box[3] || n < box[1]) continue;
        gl.bindTexture(gl.TEXTURE_2D, t.tex);
        gl.uniform4f(p.u("tile"), w, s, wide, n - s); gl.uniform1f(p.u("turn"), turn);
        gl.uniform3f(p.u("at"), 0, t.y, 2 ** t.z); gl.uniform1f(p.u("alpha"), alpha);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
    this.cover = this.want.length ? come / this.want.length : 0;
    gl.bindVertexArray(null);
    return moving;
  }

  destroy(): void {
    this.dead = true;
    for (const t of this.tiles.values()) { t.stop?.abort(); this.gl.deleteTexture(t.tex); }
    this.gl.deleteTexture(this.tex); this.gl.deleteFramebuffer(this.f); this.gl.deleteVertexArray(this.vao);
  }
}
