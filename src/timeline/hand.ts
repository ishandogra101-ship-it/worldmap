import type { Clock } from "./clock";

/** How far the hand goes from one prepared year to the next, in pixels. The dial draws itself to the same measure. */
export const gap = () => (window.innerWidth <= 760 ? 44 : 58);
/** Fewer pixels than this is a tap. */
const TAP = 5;
/** Steps for each pixel of the wheel. */
const WHEEL = 0.0062;

interface Ways {
  /** Whether a spot of the element, in pixels from its corner, belongs to time. */
  free?: (x: number, y: number) => boolean;
  begin?: () => void;
  held?: (on: boolean) => void;
}

/**
 * Lets time be dragged, flicked and scrolled on an element. The globe takes
 * what happens on itself, so this listens first and passes on what is not its own.
 */
export function holdTime(el: HTMLElement, clock: Clock, { free = () => true, begin, held }: Ways = {}): () => void {
  let id: number | null = null, x = 0, y = 0, t = 0, moved = false, skip = false;
  const own = (e: { clientX: number; clientY: number }) => { const b = el.getBoundingClientRect(); return free(e.clientX - b.left, e.clientY - b.top); };
  const down = (e: PointerEvent) => {
    skip = false;
    if (id !== null || e.button !== 0 || !own(e)) return;
    id = e.pointerId; x = e.clientX; y = e.clientY; t = e.timeStamp; moved = false;
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - x, dy = e.clientY - y;
    if (!moved) {
      if (Math.hypot(dx, dy) < TAP) return;
      moved = true;
      el.setPointerCapture(id);
      begin?.(); held?.(true);
      clock.grab();
      x = e.clientX; y = e.clientY; t = e.timeStamp; // begin from here, so that the year does not jump over the first few pixels
      return;
    }
    clock.pull(-dx / gap(), e.timeStamp - t);
    x = e.clientX; y = e.clientY; t = e.timeStamp;
  };
  const up = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    id = null;
    if (!moved) return;
    skip = true;
    held?.(false);
    clock.drop(e.timeStamp - t > 90);
  };
  const click = (e: MouseEvent) => { if (skip) { e.stopPropagation(); e.preventDefault(); skip = false; } };
  const wheel = (e: WheelEvent) => {
    if (e.ctrlKey || !own(e)) return;
    e.preventDefault(); e.stopPropagation();
    begin?.();
    const by = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    clock.nudge(Math.max(-160, Math.min(160, by * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 300 : 1))) * WHEEL);
  };
  /** what the map must not hear about */
  const block = (e: Event) => { const p = (e as TouchEvent).touches?.[0] ?? (e as MouseEvent); if (p && (id !== null || own(p))) e.stopPropagation(); };
  const o = { capture: true } as const, w = { capture: true, passive: false } as const;
  el.addEventListener("pointerdown", down, o); el.addEventListener("pointermove", move, o);
  el.addEventListener("pointerup", up, o); el.addEventListener("pointercancel", up, o);
  el.addEventListener("click", click, o); el.addEventListener("wheel", wheel, w);
  el.addEventListener("mousedown", block, o); el.addEventListener("touchstart", block, o); el.addEventListener("dblclick", block, o);
  return () => {
    el.removeEventListener("pointerdown", down, o); el.removeEventListener("pointermove", move, o);
    el.removeEventListener("pointerup", up, o); el.removeEventListener("pointercancel", up, o);
    el.removeEventListener("click", click, o); el.removeEventListener("wheel", wheel, w);
    el.removeEventListener("mousedown", block, o); el.removeEventListener("touchstart", block, o); el.removeEventListener("dblclick", block, o);
  };
}
