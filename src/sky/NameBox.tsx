import { useId, useMemo, useRef, useState } from "react";
import { portrait } from "../data/faces";
import { suggest, type Life } from "./lives";

export function Face({ id, name, on = true, least }: { id: string; name: string; on?: boolean; least?: number }) {
  const p = portrait(`portraits/${id}.jpg`, least);
  return <span className="tinyface"><i aria-hidden="true">{name[0]}</i>{on && <img src={p.src} alt="" title={name} style={p.style as React.CSSProperties} onError={(e) => { e.currentTarget.remove(); }} />}</span>;
}

/** Type a name, pick somebody. The list holds everybody widely known who is no longer alive. */
export default function NameBox({ all, lost, not, label, placeholder, onPick }: { all: Life[] | null; lost: boolean; not: Set<string>; label: string; placeholder: string; onPick: (p: Life) => void }) {
  const [typed, setTyped] = useState(""), [at, setAt] = useState(0);
  const id = useId(), list = useMemo(() => (all ? suggest(all, typed, not) : []), [all, typed]); // eslint-disable-line react-hooks/exhaustive-deps
  const box = useRef<HTMLInputElement | null>(null);
  const take = (p: Life) => {
    setTyped(""); setAt(0); onPick(p);
    // on a phone the keyboard goes away, so that what the guess taught can be read
    if (window.matchMedia("(pointer: coarse)").matches) { box.current?.blur(); window.setTimeout(() => document.querySelector(".same__guess")?.scrollIntoView({ block: "start" }), 60); }
    else box.current?.focus();
  };
  const open = typed.trim().length > 1;
  return (
    <div className="same__guess">
      <input
        ref={box} type="text" value={typed} placeholder={placeholder} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="go"
        role="combobox" aria-label={label} aria-expanded={open && list.length > 0} aria-controls={`${id}l`} aria-activedescendant={open && list[at] ? `${id}${at}` : undefined} aria-autocomplete="list"
        onChange={(e) => { setTyped(e.target.value); setAt(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (list.length) setAt((at + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length); }
          else if (e.key === "Enter" && list[at]) { e.preventDefault(); take(list[at]); }
          else if (e.key === "Escape") { if (typed) { e.stopPropagation(); setTyped(""); } else e.currentTarget.blur(); }
        }}
      />
      {open && (
        <ul className="same__list" id={`${id}l`} role="listbox">
          {list.map((p, i) => (
            <li key={p.id} id={`${id}${i}`} role="option" aria-selected={i === at} onPointerDown={(e) => e.preventDefault()} onClick={() => take(p)} onPointerMove={() => setAt(i)}>
              <Face id={p.id} name={p.name} on={p.face} /><span><b>{p.name}</b><small>{p.what}</small></span>
            </li>
          ))}
          {!list.length && <li className="same__none">{lost ? "The list of names did not load. Check your connection." : all ? "Nobody by that name here. Living people are not in the list." : "Getting the names"}</li>}
        </ul>
      )}
    </div>
  );
}
