import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { canGoBack, goBack, hash, share } from "../app/link";
import { toggleSaved, useMem } from "../app/kept";
import { say, store } from "../app/store";
import { useDrag } from "../app/drag";
import { useVisit } from "../app/focus";
import { Icon } from "../design/icons";

/** The one place where words about the map are read: beside the globe, or under it on a phone. */
export default function Sheet({ label, onClose, children, id, keep }: { label: string; onClose: () => void; children: ReactNode; id: string; /** what to call it among the favourites */ keep?: { name: string; note: string } }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [more, setMore] = useState(false), [down, setDown] = useState(false);
  const { saved } = useMem();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollTop = 0;
    const check = () => { setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 2); setDown(el.scrollTop > 12); };
    check();
    el.addEventListener("scroll", check, { passive: true });
    const ro = new ResizeObserver(check);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => { el.removeEventListener("scroll", check); ro.disconnect(); };
  }, [id]);
  const has = !!keep && saved.some((x) => x.name === keep.name);
  const box = useRef<HTMLElement | null>(null);
  const shut = useRef(onClose);
  shut.current = onClose;
  const leave = useCallback(() => shut.current(), []);
  useDrag(box, ref, leave);
  useVisit(box, id);
  return (
    <aside ref={box} tabIndex={-1} className={`sheet ${more ? "has-more" : ""} ${down ? "is-down" : ""}`} aria-label={label}>
      <button className="sheet__grab" aria-label="Make this panel taller or shorter" onClick={() => box.current?.toggleAttribute("data-tall")} />
      <div className="sheet__bar">
        {canGoBack() && <Tool word="Back" onClick={goBack} d="M10 5 3 12l7 7M4 12h17" />}
        <span />
        {keep && <Tool word={has ? "Saved" : "Save"} on={has} d="M12 20.5C5 15.8 2.8 12.4 2.8 9A5 5 0 0 1 12 6.2 5 5 0 0 1 21.2 9c0 3.400-2.200 6.800-9.200 11.500Z"
          onClick={() => { toggleSaved({ link: hash(), name: keep.name, note: keep.note, year: store.get().year }); say(has ? "Removed" : "Saved. Find it in search, under Yours."); }} />}
        {keep && <Tool word="Share" onClick={() => void share()} d="M12 15V3.500M7 8l5-5 5 5M5 12v8h14v-8" />}
        <button className="sheet__tool sheet__tool--x" onClick={onClose} aria-label="Close" title="Close"><Icon name="close" size={20} /></button>
      </div>
      <div className="sheet__scroll" ref={ref}>{children}</div>
    </aside>
  );
}

function Tool({ word, d, onClick, on }: { word: string; d: string; onClick: () => void; on?: boolean }) {
  return (
    <button className={`sheet__tool ${on ? "is-on" : ""}`} aria-pressed={on} onClick={onClick}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>{word}
    </button>
  );
}
