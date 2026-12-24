import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { openPage, store, togglePlay, useAtlas, setYear, select } from "../app/store";
import { share } from "../app/link";
import { startCompare } from "../compare/start";
import { somewhere } from "../hud/surprise";
import { formatYear, midYear } from "../util";
import { entityOf } from "../data/entities";
import { find, warmUp, GROUP_LABEL, type Found, type SearchResult, type ResultKind } from "./find";
import { loadWords } from "./spelling";
import { mapController } from "../map/HistoricalMap";
import { goToState, goToTown } from "../map/goTo";
import { useHold } from "../app/focus";
import { Icon, type IconName } from "../design/icons";

const KIND_ICON: Record<ResultKind, IconName> = {
  year: "event",
  ruler: "ruler",
  figure: "person",
  event: "battle",
  place: "city",
  state: "polity",
  action: "compare",
};

/** Everything the app can do that is not on the screen. */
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

const SUGGESTIONS = ["India", "Moon landing", "Akbar", "Istanbul", "1492", "Leonardo da Vinci"];
const NOTHING: Found = { results: [] };

/** A new box every time it opens, so nothing is left from the last search. */
export default function CommandPalette() {
  return useAtlas((s) => s.commandOpen) ? <Palette /> : null;
}

function Palette() {
  const year = useAtlas((s) => s.year);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  /** the last answer, and the question it belongs to */
  const [got, setGot] = useState<{ q: string; found: Found }>({ q: "", found: NOTHING });
  const inputRef = useRef<HTMLInputElement | null>(null);
  const box = useHold(inputRef);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!q.trim()) { setGot({ q: "", found: NOTHING }); return; }
    let alive = true;
    const t = window.setTimeout(() => {
      void find(q, store.get().entities).catch(() => NOTHING).then((found) => { if (alive) { setGot({ q, found }); setActive(0); } });
    }, 110);
    return () => { alive = false; window.clearTimeout(t); };
  }, [q]);
  const { results, instead } = got.found;
  const done = got.q === q;

  useLayoutEffect(() => {
    warmUp();
    loadWords();
  }, []);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const close = () => store.set({ commandOpen: false });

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

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.max(0, Math.min(i + 1, results.length - 1))); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Enter") {
      e.preventDefault();
      if (done) { if (results[active]) void run(results[active]); }
      // typed and pressed at once: answer the whole question, not half of it
      else void find(q, store.get().entities).then(({ results: [top] }) => { if (top) void run(top); });
    }
  };

  const groups: { kind: ResultKind; items: { r: SearchResult; i: number }[] }[] = [];
  results.forEach((r, i) => {
    let g = groups.find((x) => x.kind === r.kind);
    if (!g) { g = { kind: r.kind, items: [] }; groups.push(g); }
    g.items.push({ r, i });
  });

  return (
    <div className="palette-scrim" onPointerDown={close}>
      <div
        className="palette"
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label="Search history"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="palette__field">
          <Icon name="search" size={17} />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="A town, country, person, event or year"
            aria-label="Search"
            spellCheck={false}
            role="combobox"
            aria-expanded={results.length > 0}
            aria-controls="found"
            aria-activedescendant={results.length ? `found-${active}` : undefined}
            autoComplete="off"
          />
          <button className="palette__esc" onClick={close}>Close</button>
        </div>

        <div className="palette__body" id="found" ref={listRef}>
          {!q && (
            <div className="palette__empty">
              <p className="palette__emptyTitle">Try one of these</p>
              <div className="palette__chips">
                {SUGGESTIONS.map((s) => (
                  <button key={s} className="chip" onClick={() => setQ(s)}>{s}</button>
                ))}
              </div>
              <div className="ways">
                {WAYS.map((w) => <button key={w.note} onClick={() => { close(); w.go(); }}><b>{w.name(formatYear(year))}</b><span>{w.note}</span></button>)}
              </div>
            </div>
          )}

          {done && q.trim() && results.length === 0 && (
            <div className="palette__empty">
              <p className="palette__emptyTitle">Nothing found for “{q}”</p>
              <p className="palette__emptyBody">Try another spelling, or a town, a person or a year.</p>
            </div>
          )}

          {instead && <p className="palette__instead">Showing results for <strong>{instead}</strong></p>}

          {groups.map((g) => (
            <div key={g.kind} className="palette__group">
              <div className="eyebrow palette__groupLabel">{GROUP_LABEL[g.kind]}</div>
              {g.items.map(({ r, i }) => (
                <button
                  key={r.id}
                  data-i={i}
                  id={`found-${i}`}
                  className={`presult ${i === active ? "is-active" : ""}`}
                  onPointerEnter={() => setActive(i)}
                  onClick={() => void run(r)}
                >
                  <span className="presult__icon"><Icon name={KIND_ICON[r.kind]} size={15} /></span>
                  <span className="presult__text">
                    <span className="presult__title">{r.title}</span>
                    {r.subtitle && <span className="presult__sub">{r.subtitle}</span>}
                  </span>
                  {r.detail && <span className="presult__detail tnum">{r.detail}</span>}
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
