import { useEffect, useId, useRef, useState } from "react";
import { store } from "../app/store";
import { townsLike, warmUp } from "../search/find";
import { goHere } from "./go";

interface Found { id: string; title: string; subtitle?: string; lng: number; lat: number }

/** Type a town, pick it, and off you go. Used on the first screen and on the page itself. */
export default function TownBox({ autoFocus }: { autoFocus?: boolean }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState<Found[]>([]);
  const [none, setNone] = useState(false);
  const [on, setOn] = useState(0);
  const box = useRef<HTMLInputElement | null>(null);
  const id = useId();
  useEffect(() => { if (autoFocus && window.matchMedia("(pointer: fine)").matches) box.current?.focus(); }, [autoFocus]);
  useEffect(() => {
    if (q.trim().length < 2) { setList([]); setNone(false); return; }
    let alive = true;
    const t = window.setTimeout(() => void townsLike(q, store.get().entities).catch(() => []).then((l) => { if (alive) { setList(l); setOn(0); setNone(!l.length); } }), 120);
    return () => { alive = false; window.clearTimeout(t); };
  }, [q]);
  const go = (f?: Found) => { if (f) { setQ(""); void goHere(f.lng, f.lat, f.title); } };
  return (
    <div className="town">
      <input ref={box} value={q} placeholder="Type your town" aria-label="Type your town" autoComplete="off" spellCheck={false} role="combobox" aria-expanded={list.length > 0} aria-controls={id} aria-activedescendant={list[on] ? `${id}-${on}` : undefined}
        onFocus={warmUp} onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setOn((i) => Math.min(i + 1, list.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setOn((i) => Math.max(0, i - 1)); }
          else if (e.key === "Enter") { if (list.length) go(list[on]); else void townsLike(q, store.get().entities).then((l) => go(l[0])); }
          else if (e.key === "Escape" && q) { e.stopPropagation(); setQ(""); }
        }} />
      {(list.length > 0 || none) && (
        <ul id={id} role="listbox" className="town__list">
          {list.map((f, i) => <li key={f.id} id={`${id}-${i}`} role="option" aria-selected={i === on} className={i === on ? "is-on" : ""} onPointerDown={(e) => { e.preventDefault(); go(f); }}><b>{f.title}</b>{f.subtitle && <span>{f.subtitle}</span>}</li>)}
          {none && <li>No town by that name</li>}
        </ul>
      )}
    </div>
  );
}
