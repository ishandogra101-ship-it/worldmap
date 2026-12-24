import { useEffect, type RefObject } from "react";

/** The phone held upright, where a panel is a sheet at the bottom. The same line as in index.css. */
const PHONE = "(max-width: 700px)";

/**
 * Lets a finger pull a sheet up to nearly the whole screen, back to half, or away.
 *
 * It listens on the whole sheet. Pulling up in the words grows a half-open sheet
 * before they start to scroll, and pulling down at the top of them shrinks it.
 */
export function useDrag(ref: RefObject<HTMLElement | null>, scroll: RefObject<HTMLElement | null>, onClose: () => void): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let y0 = 0, x0 = 0, h0 = 0, h = 0, last = 0, lastT = 0, speed = 0;
    let state: "no" | "maybe" | "yes" = "no", words = false;
    const start = (e: TouchEvent) => {
      state = "no";
      if (e.touches.length !== 1 || !matchMedia(PHONE).matches || (e.target as HTMLElement).closest("input, select, textarea")) return;
      state = "maybe";
      words = !!scroll.current?.contains(e.target as Node);
      y0 = last = e.touches[0].clientY; x0 = e.touches[0].clientX; h0 = h = el.getBoundingClientRect().height; lastT = e.timeStamp; speed = 0;
    };
    const move = (e: TouchEvent) => {
      if (state === "no") return;
      const y = e.touches[0].clientY, dy = y - y0;
      if (state === "maybe") {
        if (Math.abs(dy) < 6 && Math.abs(e.touches[0].clientX - x0) < 6) return;
        const s = scroll.current, up = dy < 0;
        const ours = Math.abs(dy) > Math.abs(e.touches[0].clientX - x0) && (!words || (up ? !el.hasAttribute("data-tall") && !!s && s.scrollHeight > s.clientHeight + 2 : (s?.scrollTop ?? 0) <= 0));
        if (!ours) { state = "no"; return; }
        state = "yes";
        el.setAttribute("data-dragged", "");
      }
      e.preventDefault();
      const dt = e.timeStamp - lastT;
      if (dt > 0) speed = 0.6 * speed + 0.4 * ((y - last) / dt);
      last = y; lastT = e.timeStamp;
      h = Math.max(60, Math.min(window.innerHeight - 70, h0 - dy));
      el.style.height = `${h}px`;
    };
    const end = () => {
      if (state !== "yes") { state = "no"; return; }
      state = "no";
      el.removeAttribute("data-dragged");
      el.style.height = "";
      const share = (h - speed * 160) / window.innerHeight; // where it would coast to
      if (share < 0.32) { onClose(); return; }
      el.toggleAttribute("data-tall", share > 0.68);
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start); el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end); el.removeEventListener("touchcancel", end);
    };
  }, [onClose]);
}
