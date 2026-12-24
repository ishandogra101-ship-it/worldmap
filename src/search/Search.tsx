import { useEffect, useRef, useState } from "react";
import { openPage, store, togglePlay, useAtlas, setYear, select } from "../app/store";
import { share } from "../app/link";
import { startCompare } from "../compare/start";
import { somewhere } from "../hud/surprise";
import { formatYear, midYear } from "../util";
import { entityOf } from "../data/entities";
import { colorForGroup } from "../map/palette";
import { find, warmUp, GROUP_LABEL, type Found, type SearchResult } from "./find";
import { loadWords } from "./spelling";
import { mapController } from "../map/HistoricalMap";
import { goToState, goToTown } from "../map/goTo";
import { Icon } from "../design/icons";
import { Face } from "../sky/NameBox";
import { hasFace } from "../data/faces";

/** Everything the app can do that has no place on the first screen. */
const WAYS: { name: (year: string) => string; note: string; go: () => void }[] = [
  { name: (y) => `Everything in ${y}`, note: "States, rulers, people and events", go: () => openPage("year") },
  { name: () => "Stories", note: "Short walks through history, with pictures", go: () => openPage("stories") },
  { name: () => "Take me somewhere", note: "Another time and place each time", go: () => void somewhere() },
  { name: () => "Watch the years go by", note: "From this year on, slowly", go: togglePlay },
  { name: () => "Compare two years", note: "Side by side", go: startCompare },
  { name: () => "See the whole globe", note: "Back out from where you are", go: () => mapController.home() },
  { name: () => "Yours", note: "What you saved, and where you have been", go: () => openPage("saved") },
  { name: () => "Share this view", note: "A link to this year and place", go: () => void share() },
  { name: () => "Map settings", note: "What the map shows, and sound", go: () => openPage("more") },
  { name: () => "About and sources", note: "Where all this comes from", go: () => store.set({ aboutOpen: true }) },
];
const NOTHING: Found = { results: [] };

/** The box at the top left. An empty one lists everything else there is to do. */
export default function Search() {
  const open = useAtlas((s) => s.commandOpen);
  const year = useAtlas((s) => s.year);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  /** the last answer, and the question it belongs to */
  const [got, setGot] = useState<{ q: string; found: Found }>({ q: "", found: NOTHING });
  const box = useRef<HTMLDivElement | null>(null), input = useRef<HTMLInputElement | null>(null), list = useRef<HTMLDivElement | null>(null);
  const close = () => store.set({ commandOpen: false });

  useEffect(() => {
    if (!q.trim()) { setGot({ q: "", found: NOTHING }); return; }
    let alive = true;
    const t = window.setTimeout(() => {
      void find(q, store.get().entities).catch(() => NOTHING).then((found) => { if (alive) { setGot({ q, found }); setActive(0); } });
    }, 110);
    return () => { alive = false; window.clearTimeout(t); };
  }, [q]);

  useEffect(() => {
    if (!open) { setQ(""); setActive(0); if (document.activeElement === input.current) input.current?.blur(); return; }
    input.current?.focus({ preventScroll: true });
    warmUp();
    loadWords();
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) close(); };
    window.addEventListener("pointerdown", away);
    window.addEventListener("focusin", away);
    return () => { window.removeEventListener("pointerdown", away); window.removeEventListener("focusin", away); };
  }, [open]);

  const typed = q.trim() !== "", done = got.q === q, { results, instead } = got.found;
  const rows = typed ? results.length : WAYS.length;
  useEffect(() => { list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" }); }, [active]);

  const run = async (r: SearchResult) => {
    close();
    store.set({ playing: false, story: null });
    if (r.action === "compare") {
      const s = store.get();
      store.set({ compareYear: r.year ?? (s.year > 1626 ? s.year - 300 : s.year + 300) });
    } else if (r.year !== undefined) {
      setYear(r.year);
    } else if (r.state) {
      await goToState(r.state).catch(() => store.set({ fault: "borders" }));
    } else if (r.town) {
      goToTown(r.town);
    } else {
      const entity = r.entity ?? (r.row && (await entityOf(r.row)));
      if (!entity) { store.set({ fault: "people" }); return; }
      if (entity.kind === "city") {
        const y = store.get().year; // a city can be shown in any year it was on the list
        setYear(Math.min(Math.max(y, entity.startYear), entity.endYear));
      } else setYear(entity.kind === "event" ? entity.startYear : midYear(entity));
      select({ kind: "entity", entity });
      mapController.frameEntity(entity);
    }
  };
  const way = (i: number) => { close(); WAYS[i].go(); };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (q) setQ(""); else close(); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (rows) setActive((active + (e.key === "ArrowDown" ? 1 : rows - 1)) % rows); }
    else if (e.key === "Enter") {
      e.preventDefault();
      if (!typed) way(active);
      else if (done) { if (results[active]) void run(results[active]); }
      // typed and pressed at once: answer the whole question, not half of it
      else void find(q, store.get().entities).then(({ results: [top] }) => { if (top) void run(top); });
    }
  };
  const row = (i: number) => ({ "data-i": i, id: `found-${i}`, role: "option", "aria-selected": i === active, tabIndex: -1, className: `search__row ${i === active ? "is-on" : ""}`, onPointerMove: () => setActive(i) });

  return (
    <div className="search card" ref={box} role="search">
      <label>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.500" cy="10.500" r="6.500" /><path d="m15.500 15.500 5 5" /></svg>
        <input ref={input} type="text" value={q} placeholder="Search a state, person or year" aria-label="Search a state, person, place or year"
          autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" role="combobox" aria-expanded={open} aria-controls="found" aria-activedescendant={open && rows ? `found-${active}` : undefined}
          onFocus={() => store.set({ commandOpen: true, games: false })} onChange={(e) => { setQ(e.target.value); setActive(0); store.set({ commandOpen: true }); }} onKeyDown={onKeyDown} />
        {open && <button type="button" className="search__clear" aria-label={q ? "Clear" : "Close the search"} onClick={() => { if (q) { setQ(""); input.current?.focus(); } else close(); }}><Icon name="close" size={15} /></button>}
      </label>
      {open && (
        <div className="search__list" id="found" role="listbox" aria-label={typed ? "Results" : "More to do"} ref={list}>
          {!typed && WAYS.map((w, i) => (
            <button key={w.note} {...row(i)} onClick={() => way(i)}><span /><span><b>{w.name(formatYear(year))}</b><small>{w.note}</small></span></button>
          ))}
          {typed && done && !results.length && <p className="search__say">Nothing found for <b>{q}</b>. Try another spelling.</p>}
          {typed && instead && results.length > 0 && <p className="search__say">Showing results for <b>{instead}</b></p>}
          {typed && results.map((r, i) => (
            <button key={r.id} {...row(i)} onClick={() => void run(r)}>
              <Pic r={r} />
              <span><b>{r.title}</b>{r.subtitle && <small>{r.subtitle}</small>}</span>
              <span className="search__when tnum">{r.detail ?? GROUP_LABEL[r.kind]}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const ICON = { year: "event", action: "compare", place: "city", event: "event", ruler: "ruler", figure: "person", state: "polity" } as const;
/** A face for a person, the state's own colour for a state, and a small sign for the rest. */
function Pic({ r }: { r: SearchResult }) {
  if (r.kind === "ruler" || r.kind === "figure") {
    const id = r.id.slice(2).split("#")[0];
    return <Face id={id} name={r.title} on={hasFace(id)} />;
  }
  return <span className="search__pic">{r.state ? <i style={{ background: colorForGroup(r.state.name) }} /> : <Icon name={ICON[r.kind]} size={17} />}</span>;
}
