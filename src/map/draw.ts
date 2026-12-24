import type maplibregl from "maplibre-gl";
import { DETAIL_ZOOM, loadDetail, type Drawn } from "./borders";

/**
 * Puts one year on one map, in the detail the zoom deserves.
 *
 * The light outlines always go up first, so the year changes at once. The
 * detailed ones follow only when the view is close enough to need them, and
 * only once the reader has stopped moving.
 */
export class BorderPainter {
  private file = "";
  private light: Drawn | null = null;
  private fine = false;
  private timer = 0;

  constructor(private map: maplibregl.Map) {
    map.on("zoomend", () => this.refine());
  }

  /**
   * Whether the year is now on the map. A map in a background tab has not even
   * read its own style, and there is nothing yet to put the borders on: then
   * the caller must not take the year as drawn, and ask again once it loads.
   */
  show(file: string, light: Drawn): boolean {
    this.file = file;
    this.light = light;
    const on = this.put(light, false);
    if (on) this.refine();
    return on;
  }

  private put(d: Drawn, fine: boolean): boolean {
    const b = this.map.getSource("borders") as maplibregl.GeoJSONSource | undefined;
    const l = this.map.getSource("lines") as maplibregl.GeoJSONSource | undefined;
    if (!b || !l) return false;
    b.setData(d.fc as GeoJSON.FeatureCollection);
    l.setData(d.lines as GeoJSON.FeatureCollection);
    this.fine = fine;
    return true;
  }

  private refine(): void {
    window.clearTimeout(this.timer);
    if (!this.light) return;
    const close = this.map.getZoom() >= DETAIL_ZOOM;
    if (close === this.fine) return;
    if (!close) { this.put(this.light, false); return; }
    const file = this.file;
    this.timer = window.setTimeout(() => {
      loadDetail(file)
        .then((d) => { if (file === this.file && this.map.getZoom() >= DETAIL_ZOOM) this.put(d, true); })
        .catch(() => { /* the light outlines stay up */ });
    }, 250);
  }
}
