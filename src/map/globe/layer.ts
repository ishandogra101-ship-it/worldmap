import type maplibregl from "maplibre-gl";
import type { CustomLayerInterface, CustomRenderMethodInput, Map as GLMap } from "maplibre-gl";
import { asset, still } from "../../util";
import { DARK, LITE } from "../palette";
import { loadAtlas, mask, palette, photo, pile, trueRow, type loadPictures } from "./baked";
import { cut, type Cut } from "./cut";
import { Exact, WORLD, type Box } from "./exact";
import { Photo } from "./photo";
import { GLOBE, SCREEN } from "./shaders";
import { Program, SPARE, type GL } from "./gl";
import { rays, type Rays } from "./rays";

/** From this near the more finely traced borders are fetched. */
const DETAIL_ZOOM = 4.2;
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const TEN = new Float32Array([...DARK, ...LITE].flatMap(rgb));
/** Seconds that each change takes to all but finish. */
const EASE = { real: 0.22, back: 0.12, look: 0.35, choose: 0.25, hover: 0.12, sea: 0.25 };

export type Pictures = Awaited<ReturnType<typeof loadPictures>>;
interface Asked { year: number; file: string; peoples?: string }

/** What the globe is drawn from; HistoricalMap and Compare each have one. */
export class GlobeLayer implements CustomLayerInterface {
  readonly id = "globe";
  readonly type = "custom" as const;
  readonly renderingMode = "2d" as const;
  private map!: GLMap;
  private gl!: GL;
  private p!: Program;
  private vao!: WebGLVertexArrayObject;
  private exact!: Exact;
  private photo!: Photo;
  private tex: Record<string, WebGLTexture | null> = {};
  private pal!: { tex: WebGLTexture; rows: number };
  /** a place between two prepared years, such as 12.4 */
  private pos = 0;
  private moving = false;
  private asked: Asked | null = null;
  /** the year whose true borders are in the window */
  private ready: Asked | null = null;
  private names: string[] = [];
  private folk: string[] = [];
  private fine = false;
  private chosen: { group?: string; people?: string } = {};
  private over: { group?: string; people?: string } = {};
  private atlas = false;
  private now = { real: 0, look: 0, flash: 0, choose: 0, hover: 0, sea: 0 };
  private last = 0;
  private stale = true;
  private rays: Rays | null = null;
  private waterYear = 0;
  private sea = "";
  /** what the open sea is made of, for knowing whether a spot is in it */
  shore: { box: Box; cut: Cut } | null = null;
  private lakes: number[] = [];
  private gone = false;

  /** Without `bake` the globe can only stand still, which is all that Compare's second map does. */
  constructor(private pics: Pictures, private bake: boolean, private told: { shown?: (year: number) => void; frame?: (dt: number) => boolean } = {}) {}

  /** What touches the graphics card waits for the next frame, where the map expects its settings to be changed. */
  private jobs: (() => void)[] = [];
  private made = false;
  private soon(job: () => void): void { this.jobs.push(job); this.map?.triggerRepaint(); }

  onAdd(map: GLMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.map = map;
    this.gl = gl as GL;
    // a phone short of memory takes the drawing surface away. When it comes back everything has to go up again
    map.on("webglcontextrestored", () => { this.made = false; map.triggerRepaint(); });
    if (this.asked) { const a = this.asked; this.asked = null; this.show(a); }
    if (this.atlas) this.wear(true);
  }

  private make(): void {
    const g = this.gl, q = this.pics;
    this.p = new Program(g, SCREEN, GLOBE);
    this.vao = g.createVertexArray()!;
    this.tex = { sat: photo(g, q.sat), satNow: photo(g, q.satNow), landT: mask(g, q.land), nearA: pile(g, this.bake ? q.near : q.near.slice(0, 1), false, true), whoA: pile(g, this.bake ? q.who : q.who.slice(0, 1), false, false), softA: pile(g, this.bake ? q.soft : q.soft.slice(0, 1), true, true) };
    this.tex.atl = this.tex.sat;
    this.pal = palette(g, this.bake ? q.years : null);
    this.exact = new Exact(g);
    this.photo = new Photo(g, () => this.map.triggerRepaint());
    this.made = this.stale = true;
    this.sea = "";
    const again = this.ready;
    if (again) { this.asked = this.ready = null; this.show(again); }
    if (this.atlas) this.wear(true);
    void cut({ k: "lakes", url: absolute("data/look/lakes.json") }).then((c) => {
      const years = new Set<number>();
      for (let i = 0; i < c.v.length; i += 4) { if (c.v[i + 2] > 1800) years.add(c.v[i + 2]); if (c.v[i + 3] < 9000) years.add(c.v[i + 3] + 1); }
      this.lakes = [...years].sort((a, b) => a - b);
      this.soon(() => { this.exact.set("lakes", c); this.stale = true; });
    }).catch(() => { /* the photograph alone shows the lakes */ });
  }

  onRemove(): void {
    this.gone = true;
    if (!this.made) return;
    this.exact.destroy(); this.photo.destroy();
    for (const t of new Set(Object.values(this.tex))) this.gl.deleteTexture(t);
    this.gl.deleteTexture(this.pal.tex); this.gl.deleteVertexArray(this.vao); this.gl.deleteProgram(this.p.p);
  }

  /** Where in time the dial is. Nothing is fetched for it. */
  at(pos: number, moving: boolean): void {
    this.pos = pos;
    this.moving = moving;
    this.map?.triggerRepaint();
  }

  /** The year to come to rest on. Its true borders fade in when they are here. */
  show(a: Asked): void {
    if (this.asked && a.year === this.asked.year && a.file === this.asked.file) return;
    this.asked = a;
    this.fine = false;
    if (!this.map) return;
    void this.fetch(a, false);
    if (a.peoples) void cut({ k: "peoples", url: absolute(a.peoples), year: a.year }).then((c) => {
      if (this.asked === a && !this.gone) this.soon(() => { this.exact.set("peoples", c); this.folk = c.names; this.stale = true; });
    }).catch(() => {});
    else this.soon(() => { this.exact.set("peoples", null); this.folk = []; this.stale = true; });
  }

  private async fetch(a: Asked, fine: boolean): Promise<void> {
    const [file, y] = a.file.split("#");
    try {
      const c = await cut({ k: "year", url: absolute(fine ? `data/${file}`.replace(".json", "_detail.json") : `data/${file}`), year: Number(y), land: absolute("data/look/land.webp") });
      if (this.asked !== a || this.gone || (this.fine && !fine)) return;
      this.soon(() => {
        if (this.asked !== a) return;
        this.fine = fine;
        this.exact.set("states", c);
        this.names = c.names;
        trueRow(this.gl, this.pal, c.names);
        const first = this.ready !== a;
        this.ready = a;
        this.stale = this.glowing = true;
        if (first) this.told.shown?.(a.year);
      });
    } catch (e) { if (!fine && this.asked === a) { this.asked = null; this.failed?.(e); } }
  }
  private glowing = false;
  private madeFor = 0;
  /** hears that the borders of a year would not come */
  failed: ((e: unknown) => void) | null = null;

  /** Whether the true borders of this year are what is on the globe. */
  holds(year: number): boolean { return !this.moving && this.ready?.year === year && this.now.real > 0.5; }

  choose(c: { group?: string; people?: string }): void { if (c.group || c.people) this.chosen = c; this.on = !!(c.group || c.people); this.map?.triggerRepaint(); }
  private on = false;
  hover(c: { group?: string; people?: string }): void { if (c.group || c.people) this.over = c; this.touched = !!(c.group || c.people); this.map?.triggerRepaint(); }
  private touched = false;

  /** Satellite, or the pale atlas. */
  wear(atlas: boolean): void {
    this.atlas = atlas;
    if (atlas && this.made && this.tex.atl === this.tex.sat) void loadAtlas().then((b) => this.soon(() => { this.tex.atl = photo(this.gl, b); })).catch(() => {});
    this.map?.triggerRepaint();
  }

  /** The window follows the view. It is a little larger, so that a small move needs nothing new. */
  private frameUp(r: Rays): void {
    const dpr = this.map.getPixelRatio(), density = (r.scale * dpr * Math.PI) / 180, view = r.view;
    const b = this.exact.box;
    const holds = b === WORLD ? !view || (density < 23 && (this.exact.h > 1024 || density < 9)) : !!view && density > 17 && view[1] >= b[1] - 1e-6 && view[1] + view[3] <= b[1] + b[3] + 1e-6 && (b[2] >= 360 || inside(view, b)) && density < this.madeFor * 1.4 && density > this.madeFor * 0.6;
    if (!this.stale && holds) return;
    this.madeFor = density;
    let box: Box = WORLD, w: number, h: number;
    const most = Math.min(4096, this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE) as number);
    if (!view || density < 20) { w = density < 8 ? 2048 : 4096; h = w / 2; }
    else {
      const grow = 0.16, south = Math.max(-90, view[1] - view[3] * grow), north = Math.min(90, view[1] + view[3] * (1 + grow));
      const wide = Math.min(360, view[2] * (1 + 2 * grow));
      box = [wide >= 360 ? -180 : view[0] - (wide - view[2]) / 2, south, wide, north - south];
      const near = Math.cos((Math.max(0, Math.min(Math.abs(south), Math.abs(north), south * north < 0 ? 0 : 90)) * Math.PI) / 180);
      w = Math.min(most, Math.ceil((wide * near * density) / 256) * 256);
      h = Math.min(most, Math.ceil(((north - south) * density) / 256) * 256);
    }
    this.stale = false;
    if (this.glowing) { this.glowing = false; this.exact.drawGlow(); }
    this.waterYear = this.ready?.year ?? this.asked?.year ?? 1500;
    this.exact.draw(box, w, h, this.waterYear);
    this.fetchSea(box, density);
  }

  /** The true coast, once the view is close enough to need it. */
  private fetchSea(box: Box, density: number): void {
    if (box === WORLD || density < 40) return;
    const z = Math.max(3, Math.min(7, Math.round(Math.log2((density * 360) / 1024)))), n = 2 ** z, row = (lat: number) => { const a = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180; return Math.floor(((1 - Math.asinh(Math.tan(a)) / Math.PI) / 2) * n); };
    const tiles: [number, number][] = [];
    for (let y = Math.max(0, row(box[1] + box[3])); y <= Math.min(n - 1, row(box[1])); y++) for (let x = Math.floor(((box[0] + 180) / 360) * n); x <= Math.floor(((box[0] + box[2] + 180) / 360) * n); x++) tiles.push([x, y]);
    const key = `${z}|${tiles.join(";")}`;
    if (key === this.sea || tiles.length > 80) return;
    this.sea = key;
    void cut({ k: "coast", url: absolute("data/coast.pmtiles"), z, tiles }).then((c) => {
      if (this.gone || key !== this.sea) return;
      this.soon(() => { this.exact.set("coast", c); this.shore = { box, cut: c }; this.exact.drawWater(this.waterYear); });
    }).catch(() => { if (key === this.sea) this.sea = ""; });
  }

  /** Flat pictures are drawn before the map's own frame begins. */
  prerender(gl: WebGLRenderingContext | WebGL2RenderingContext, args: CustomRenderMethodInput): void {
    const g = gl as GL;
    if (!this.made) this.make();
    for (const job of this.jobs.splice(0)) job();
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000) || 0.016;
    this.last = now;
    let more = this.told.frame?.(dt) ?? false;
    const n = this.now, calm = still();
    const go = (k: keyof typeof n, to: number, time: number) => {
      n[k] = calm || Math.abs(to - n[k]) < 0.004 ? to : n[k] + (to - n[k]) * Math.min(1, (dt / time) * 2.2);
      if (n[k] !== to) more = true;
    };
    const rest = !this.moving && !!this.ready && this.ready === this.asked;
    go("real", rest || (!this.bake && !!this.ready) ? 1 : 0, rest ? EASE.real : EASE.back);
    go("look", this.atlas && this.tex.atl !== this.tex.sat ? 1 : 0, EASE.look);
    go("choose", this.on && !this.moving ? 1 : 0, EASE.choose);
    go("hover", this.touched && !this.moving ? 1 : 0, EASE.hover);
    go("flash", this.moving ? 1 : 0, this.moving ? 0.3 : 0.7);
    const r = (this.rays = rays(this.map, args.defaultProjectionData.mainMatrix as unknown as number[]));
    // while time moves the window is not used, so nothing is drawn into it
    if (!this.moving || !this.exact.w) this.frameUp(r);
    const dated = this.years();
    if (this.moving && dated !== null) {
      const passed = (a: number, b: number) => this.lakes.some((y) => y > Math.min(a, b) && y <= Math.max(a, b));
      if (passed(dated, this.waterYear)) { this.waterYear = dated; this.exact.drawWater(dated); this.stale = true; }
    }
    go("sea", this.shore && this.exact.box !== WORLD && covers(this.shore.box, this.exact.box) ? 1 : 0, EASE.sea);
    const near = !this.atlas && this.exact.box !== WORLD && (r.scale * this.map.getPixelRatio() * Math.PI) / 180 > 13;
    if (near && this.photo.box !== this.exact.box && !this.moving) this.photo.aim(this.exact.box, (r.scale * this.map.getPixelRatio() * Math.PI) / 180);
    if (this.photo.tick()) more = true;
    if (rest && !this.fine && this.map.getZoom() >= DETAIL_ZOOM && !this.map.isMoving() && this.finer !== this.ready) { this.finer = this.ready; void this.fetch(this.ready!, true); }
    g.bindVertexArray(null);
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    if (more) this.map.triggerRepaint();
  }
  private finer: Asked | null = null;

  /** the year the dial is on, as near as the prepared years tell it */
  private years(): number | null {
    const y = this.pics.years.years, i = Math.max(0, Math.min(y.length - 2, Math.floor(this.pos)));
    return Math.round(y[i] + (y[i + 1] - y[i]) * (this.pos - i));
  }

  render(gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    const g = gl as GL, r = this.rays, p = this.p, n = this.now, x = this.exact, u = (k: string) => p.u(k);
    if (!r || !x?.w) return;
    const count = this.pics.years.years.length, i = this.bake ? Math.max(0, Math.min(count - 2, Math.floor(this.pos))) : 0, f = this.pos - i, who = this.pics.years.who;
    const num = (k: number, name?: string) => { const at = name ? this.pics.years.names.indexOf(name) : -1; return at < 0 ? -9 : who[k].indexOf(at) + 1 || -9; };
    const own = (name?: string) => (name ? this.names.indexOf(name) + 1 || -9 : -9), folk = (name?: string) => (name ? this.folk.indexOf(name) + 1 || -9 : -9);
    g.useProgram(p.p); g.bindVertexArray(this.vao);
    for (const c of [g.DEPTH_TEST, g.STENCIL_TEST, g.CULL_FACE, g.BLEND]) g.disable(c);
    const units: [string, WebGLTexture | null, boolean?][] = [["sat", this.tex.sat], ["satNow", this.tex.satNow], ["atl", this.tex.atl], ["landT", this.tex.landT], ["edges", x.tex.edges], ["water", x.tex.water], ["glow", x.tex.glow], ["photo", this.photo.tex ?? this.tex.landT], ["ids", x.tex.ids], ["pal", this.pal.tex], ["nearA", this.tex.nearA, true], ["whoA", this.tex.whoA, true], ["softA", this.tex.softA, true]];
    units.forEach(([name, t, pile], k) => { g.activeTexture(g.TEXTURE0 + k); g.bindTexture(pile ? g.TEXTURE_2D_ARRAY : g.TEXTURE_2D, t); g.uniform1i(u(name), k); });
    g.uniform2f(u("S"), g.drawingBufferWidth, g.drawingBufferHeight);
    g.uniform3fv(u("eye"), r.eye); g.uniform3fv(u("ray0"), r.mid); g.uniform3fv(u("rayX"), r.right); g.uniform3fv(u("rayY"), r.up);
    g.uniformMatrix3fv(u("M"), false, r.turn);
    g.uniform1f(u("css"), this.map.getPixelRatio()); g.uniform3fv(u("T"), TEN);
    g.uniform2i(u("slot"), i, this.bake ? i + 1 : 0);
    const s = Math.max(0, Math.min(1, (f - 0.2) / 0.6));
    g.uniform1f(u("step_"), this.bake ? s * s * (3 - 2 * s) : 0);
    g.uniform1f(u("flash"), n.flash * 4 * f * (1 - f));
    g.uniform1f(u("real"), n.real); g.uniform1f(u("look"), n.look); g.uniform1f(u("pickOn"), n.choose); g.uniform1f(u("hovOn"), n.hover);
    g.uniform1f(u("fineSea"), n.sea);
    g.uniform1f(u("photoOn"), this.photo.tex && this.exact.box !== WORLD ? 1 : 0);
    const j = this.bake ? i + 1 : 0;
    g.uniform2f(u("pickB"), num(i, this.chosen.group), num(j, this.chosen.group)); g.uniform2f(u("hovB"), num(i, this.over.group), num(j, this.over.group));
    g.uniform1f(u("pickX"), own(this.chosen.group)); g.uniform1f(u("hovX"), own(this.over.group));
    g.uniform1f(u("folkPick"), folk(this.chosen.people)); g.uniform1f(u("folkHov"), folk(this.over.people));
    g.uniform4f(u("box"), ...x.box); g.uniform4f(u("photoBox"), ...this.photo.box); g.uniform2f(u("reach"), ...x.reach);
    g.drawArrays(g.TRIANGLES, 0, 3);
    g.bindVertexArray(null);
    g.activeTexture(g.TEXTURE0 + SPARE);
  }
}

const absolute = (path: string) => new URL(asset(path), window.location.href).href;
/** Whether box a lies inside box b, round the world if need be. */
function inside(a: Box, b: Box): boolean {
  const d = ((((a[0] - b[0]) % 360) + 360) % 360);
  return d + a[2] <= b[2] + 1e-6;
}
const covers = (a: Box, b: Box) => a[1] <= b[1] + 1e-6 && a[1] + a[3] >= b[1] + b[3] - 1e-6 && inside(b, a);

export const globeOf = (map: maplibregl.Map): GlobeLayer | null => {
  const l = map.getLayer("globe") as unknown as { implementation?: GlobeLayer } | undefined;
  return l?.implementation ?? null;
};
