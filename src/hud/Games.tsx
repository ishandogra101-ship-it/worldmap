import { useEffect, useRef } from "react";
import { openPage, store, useAtlas } from "../app/store";
import { openHere } from "../here/go";
import { openSky } from "../sky/SameSky";

const GAMES: [string, () => void][] = [
  ["Same Sky", () => openSky()],
  ["How far from Newton?", () => openPage("far")],
  ["What was here?", openHere],
];

/** A tab at the left edge. The games slide out of it, and slide back when one is picked. */
export default function Games() {
  const open = useAtlas((s) => s.games);
  const box = useRef<HTMLElement | null>(null), list = useRef<HTMLUListElement | null>(null);
  useEffect(() => {
    // out of sight is also out of the way of the keyboard
    list.current?.toggleAttribute("inert", !open);
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) store.set({ games: false }); };
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [open]);
  return (
    <nav className={`games ${open ? "is-open" : ""}`} ref={box} aria-label="Games">
      <ul id="games" ref={list}>
        {GAMES.map(([name, go]) => <li key={name}><button onClick={() => { store.set({ games: false }); go(); }}>{name}</button></li>)}
      </ul>
      <button className="games__tab" aria-expanded={open} aria-controls="games" onClick={() => store.set({ games: !open })}><span>Games</span></button>
    </nav>
  );
}
