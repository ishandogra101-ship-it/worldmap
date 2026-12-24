import { useEffect } from "react";
import HistoricalMap from "./map/HistoricalMap";
import Credit from "./hud/Credit";
import Looks, { steer, Zoom } from "./hud/Looks";
import Games from "./hud/Games";
import Year from "./hud/Year";
import Pages from "./panels/Pages";
import Tooltip from "./hud/Tooltip";
import Compare from "./compare/Compare";
import StoryPlayer from "./stories/StoryPlayer";
import EntityPanel from "./panels/EntityPanel";
import About from "./panels/About";
import Search from "./search/Search";
import { loadEntities, lostSome } from "./data/entities";
import { store, useAtlas, setYear, select } from "./app/store";
import { Trouble } from "./hud/Trouble";
import { startLinks, open } from "./app/link";
import { startSound } from "./app/sound";
import { watchSeen } from "./app/kept";
import { loadShifts } from "./timeline/play";
import SameSky, { closeSky, openSky } from "./sky/SameSky";
import { NAME } from "./name";
import Said, { Spoken } from "./hud/Said";

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable;
}

/**
 * The people are the heaviest download, so on a first visit they wait until the
 * globe is there to look at.
 */
function mapDrawn(): Promise<void> {
  const ready = () => !store.get().opening || !store.get().loadingMap;
  if (ready()) return Promise.resolve();
  return new Promise((done) => {
    const go = () => { stop(); window.clearTimeout(late); done(); };
    const stop = store.subscribe(() => { if (ready()) go(); });
    const late = window.setTimeout(go, 15000);
  });
}

export default function App() {
  const attempt = useAtlas((s) => s.attempt);

  // handle used by the screenshot/regression harness
  useEffect(() => {
    (window as unknown as { __atlasSetYear?: (y: number) => void }).__atlasSetYear = setYear;
  }, []);

  useEffect(() => {
    mapDrawn().then(loadEntities)
      .then((entities) => store.set(lostSome() ? { entities, booted: true, fault: store.get().fault ?? "people" } : { entities, booted: true }))
      .catch(() => store.set({ booted: true }));
    // so that nothing has to be fetched once history plays
    void mapDrawn().then(() => loadShifts()).catch(() => {});
  }, [attempt]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = store.get();

      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        store.set({ commandOpen: !s.commandOpen });
        return;
      }
      if (isTyping(e.target) && document.activeElement === e.target) return;

      if (e.key === "/" && !s.commandOpen && !s.aboutOpen) { e.preventDefault(); store.set({ commandOpen: true }); return; }
      if (!s.commandOpen && !s.aboutOpen && !s.sky && steer(e)) return;
      if (e.key !== "Escape") return;
      if (s.commandOpen) store.set({ commandOpen: false });
      else if (s.aboutOpen) store.set({ aboutOpen: false });
      else if (s.games) store.set({ games: false });
      else if (s.selection) select(null);
      else if (s.page) store.set({ page: null, here: null });
      else if (s.sky) closeSky();
      else if (s.playing) store.set({ playing: false });
      else if (s.compareYear !== null) store.set({ compareYear: null });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // the globe stops turning at the first touch of anything
  useEffect(() => {
    if (!store.get().opening) return;
    const kinds = ["pointerdown", "wheel", "keydown", "touchstart"] as const;
    const rest = () => { store.set({ opening: false }); kinds.forEach((k) => window.removeEventListener(k, rest, true)); };
    kinds.forEach((k) => window.addEventListener(k, rest, { capture: true, passive: true }));
    return () => kinds.forEach((k) => window.removeEventListener(k, rest, true));
  }, []);

  // a link that was opened, or today's round
  useEffect(() => {
    const stop = [startLinks(), watchSeen(), startSound()];
    const h = window.location.hash;
    if (h === "#same-sky" || h === "#puzzle") openSky();
    else if (h.length > 1) void open(h, true);
    return () => stop.forEach((f) => f());
  }, []);

  return (
    <div className="app">
      <a className="skip" href="#year" onClick={(e) => { e.preventDefault(); document.getElementById("year")?.focus(); }}>Skip the map and go to the year</a>
      <h1 className="unseen">{NAME}</h1>
      <HistoricalMap />
      <Compare />
      <Year />
      <Games />
      <Search />
      <Looks />
      <Zoom />
      <Credit />
      <StoryPlayer />
      <Pages />
      <SameSky />
      <EntityPanel />

      <Tooltip />
      <About />
      <Trouble />
      <Said />
      <Spoken />
    </div>
  );
}
