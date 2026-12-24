import type maplibregl from "maplibre-gl";

/**
 * Melts one year's map into the next.
 *
 * A copy of the old picture is laid over the globe, the new borders go up
 * underneath, and the copy fades. It is skipped while the globe is moving or
 * the years are flying past, where a still copy would only smear.
 */
export class Fader {
  private copy = document.createElement("canvas");
  private last = 0;
  private held = false;
  private timer = 0;

  constructor(private map: maplibregl.Map) {
    this.copy.className = "map__fade";
    this.copy.setAttribute("aria-hidden", "true");
    map.getCanvas().after(this.copy);
    map.on("movestart", this.drop);
  }

  /** Resolves once the old picture is safely copied, or at once when there is no time for it. */
  hold(): Promise<void> {
    const now = performance.now(), quick = now - this.last < 220;
    this.last = now;
    if (quick || this.map.isMoving()) { this.drop(); return Promise.resolve(); }
    return new Promise((done) => {
      const copy = () => {
        const from = this.map.getCanvas(), c = this.copy;
        if (c.width !== from.width || c.height !== from.height) { c.width = from.width; c.height = from.height; }
        const g = c.getContext("2d");
        g?.clearRect(0, 0, c.width, c.height);
        g?.drawImage(from, 0, 0);
        c.style.transition = "none";
        c.style.opacity = "1";
        this.held = true;
        window.clearTimeout(give);
        done();
      };
      // A hidden tab draws nothing, and a busy one draws late. By then the new year may be up,
      // so a copy that comes after we stopped waiting must not be made at all.
      const give = window.setTimeout(() => { this.map.off("render", copy); done(); }, 120);
      this.map.once("render", copy);
      this.map.triggerRepaint();
    });
  }

  release(): void {
    if (!this.held) return;
    window.clearTimeout(this.timer);
    const go = () => { window.clearTimeout(this.timer); this.held = false; this.copy.style.transition = "opacity .6s ease"; this.copy.style.opacity = "0"; };
    // the new shapes are cut on another thread; wait for them, but not for long
    this.timer = window.setTimeout(go, 700);
    this.map.once("idle", () => { if (this.held) go(); });
  }

  private drop = () => { this.held = false; window.clearTimeout(this.timer); this.copy.style.transition = "none"; this.copy.style.opacity = "0"; };

  destroy(): void { this.map.off("movestart", this.drop); this.copy.remove(); }
}
