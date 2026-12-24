import { useEffect } from "react";
import HistoricalMap from "./map/HistoricalMap";
import Timeline from "./timeline/Timeline";
import Sky from "./hud/Sky";
import Top from "./hud/Top";
import Year from "./hud/Year";
import Zoomer from "./hud/Zoomer";
import Pages from "./panels/Pages";
import Tooltip from "./hud/Tooltip";
import Compare from "./compare/Compare";
import StoryPlayer from "./stories/StoryPlayer";
import EntityPanel from "./panels/EntityPanel";
import About from "./panels/About";
import CommandPalette from "./search/CommandPalette";
import { loadEntities, lostSome } from "./data/entities";
import { store, useAtlas, setYear, select, togglePlay, handleYear, moveHandle } from "./app/store";
import { stepToChange, stepOneYear, loadChanges } from "./timeline/changes";
import { Trouble } from "./hud/Trouble";
import { yearToFrac, fracToYear } from "./timeline/timeScale";
import { startLinks, open } from "./app/link";
import { startSound } from "./app/sound";
import { recall, watchSeen } from "./app/kept";
import Game, { closeGame, openGame } from "./game/Game";
import SameSky, { closeSky, openSky } from "./sky/SameSky";
import { TRY } from "./sky/try";
import Said, { Spoken } from "./hud/Said";
import { startCompare } from "./hud/Top";

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable;
}

/** Space presses the thing that has the focus; only elsewhere does it play and pause. */
function isPressable(t: EventTarget | null): boolean {
  return !!(t as HTMLElement | null)?.closest?.("button, a[href], summary, select, [role=button], [role=separator]");
}

/**
 * The first screen shows a place and a year, no people. They are the heaviest
 * download, so they wait for the map, or for the reader to move on.
 */
function mapDrawn(): Promise<void> {
  if (!store.get().opening) return Promise.resolve();
  return new Promise((done) => {
    const go = () => { stop(); window.clearTimeout(late); done(); };
    const stop = store.subscribe(() => { const s = store.get(); if (!s.opening || (!s.loadingMap && !waiting)) { if (!s.opening) go(); else { waiting = window.setTimeout(go, 2500); } } });
    let waiting = 0;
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
    void loadChanges().catch(() => {});
  }, [attempt]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = store.get();

      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        store.set({ commandOpen: !s.commandOpen });
        return;
      }
      if (isTyping(e.target)) return;

      // a running story owns the arrows; it handles them on capture
      if (s.story && (e.key === "ArrowLeft" || e.key === "ArrowRight")) return;

      if (e.key === "Escape") {
        if (s.commandOpen) store.set({ commandOpen: false });
        else if (s.aboutOpen) store.set({ aboutOpen: false });
        else if (s.selection) select(null);
        else if (s.page) store.set({ page: null, here: null });
        else if (s.game) closeGame();
        else if (s.sky) closeSky();
        else if (s.playing) store.set({ playing: false });
        else if (s.compareYear !== null) store.set({ compareYear: null });
        return;
      }
      // behind an open window or menu, keys must not move the map
      if (s.commandOpen || s.aboutOpen) return;
      const letter = e.key.length === 1 && e.key !== " ";
      if (letter && (!recall().letters || e.metaKey || e.ctrlKey || e.altKey)) return;
      if (s.sky) return;
      if (s.game && e.key !== "/" && !e.key.startsWith("Arrow")) return;
      if (e.key === " " && isPressable(e.target)) return;
      if (e.key === "/") { e.preventDefault(); store.set({ commandOpen: true }); return; }
      if (e.key === "c" || e.key === "C") { e.preventDefault(); startCompare(); return; }
      if (e.key === " ") { e.preventDefault(); togglePlay(); return; }

      if (s.game && !s.game.done) {
        const by = e.shiftKey ? 25 : e.altKey ? 1 : 5;
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); moveHandle(handleYear(s) + (e.key === "ArrowLeft" ? -by : by)); }
        return;
      }
      const nudge = (mult: number) => {
        e.preventDefault();
        store.set({ playing: false });
        setYear(fracToYear(yearToFrac(store.get().year) + mult));
      };
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const dir = e.key === "ArrowLeft" ? -1 : 1;
        e.preventDefault(); // Alt with an arrow is also the browser's Back
        if (e.altKey) stepOneYear(dir);
        else if (e.shiftKey) nudge(dir * 0.02);
        else stepToChange(dir);
      }
      else if (e.key === "PageUp") nudge(-0.06);
      else if (e.key === "PageDown") nudge(0.06);
      else if (e.key === "Home") { e.preventDefault(); setYear(-3000); }
      else if (e.key === "End") { e.preventDefault(); setYear(2024); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // the first thing on screen: a link that was opened, today's puzzle, or the middle of a story
  useEffect(() => {
    const stop = [startLinks(), watchSeen(), startSound()];
    const h = window.location.hash;
    if (TRY || h === "#same-sky") openSky();
    else if (h === "#puzzle") openGame();
    else if (h.length > 1) void open(h);
    return () => stop.forEach((f) => f());
  }, []);

  return (
    <div className="app" data-try={TRY || undefined}>
      <a className="skip" href="#year" onClick={(e) => { e.preventDefault(); document.querySelector<HTMLElement>(".timeline__track")?.focus(); }}>Skip the map and go to the timeline</a>
      <Sky />
      <Top />
      <HistoricalMap />
      <Compare />
      <div className="shade" aria-hidden="true" />
      <Year />
      <Timeline />
      <Zoomer />
      <StoryPlayer />
      <Pages />
      <Game />
      <SameSky />
      <EntityPanel />

      <Tooltip />
      <CommandPalette />
      <About />
      <Trouble />
      <Said />
      <Spoken />
    </div>
  );
}
