import { useEffect, useRef, type RefObject } from "react";

const CAN = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea, summary, [tabindex="0"]';
const shown = (e: HTMLElement) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";

/** Remembers what had the keyboard before this opened, and hands it back when it closes. */
function giveBack(was: Element | null) {
  // whatever opens next takes the keyboard itself, so look only once the screen has settled
  window.setTimeout(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    if (was instanceof HTMLElement && was.isConnected && shown(was)) was.focus({ preventScroll: true });
    else document.querySelector<HTMLElement>(".top__nav button")?.focus({ preventScroll: true });
  }, 30);
}

/** A window over everything: takes the keyboard, keeps Tab inside, and gives it back. */
export function useHold(first?: RefObject<HTMLElement | null>): RefObject<HTMLDivElement> {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current, was = document.activeElement;
    if (!el) return;
    (first?.current ?? el).focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const all = [...el.querySelectorAll<HTMLElement>(CAN)].filter(shown);
      if (!all.length) { e.preventDefault(); return; }
      const at = document.activeElement, i = all.indexOf(at as HTMLElement);
      if (e.shiftKey ? i <= 0 : i === -1 || i === all.length - 1) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0].focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => { document.removeEventListener("keydown", onKey, true); giveBack(was); };
  }, []);
  return ref;
}

/** A panel beside the map: the keyboard goes to it when it opens, but may leave again. */
export function useVisit(ref: RefObject<HTMLElement | null>, id: string): void {
  const was = useRef<Element | null>(null);
  useEffect(() => { was.current = document.activeElement; return () => giveBack(was.current); }, []);
  useEffect(() => {
    const el = ref.current;
    // a text box inside may have asked for it already
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
  }, [id]);
}
