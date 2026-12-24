import { useEffect } from "react";
import HistoricalMap from "./map/HistoricalMap";
import Timeline from "./timeline/Timeline";
import Hud from "./hud/Hud";
import Moment from "./hud/Moment";
import MomentStrip from "./hud/MomentStrip";
import Tooltip from "./hud/Tooltip";
import Onboarding from "./hud/Onboarding";
import Compare from "./compare/Compare";
import StoryPlayer from "./stories/StoryPlayer";
import EntityPanel from "./panels/EntityPanel";
import About from "./panels/About";
import CommandPalette from "./search/CommandPalette";
import { loadEntities, lostSome } from "./data/entities";
import { store, useAtlas, setYear, select, toggleCompare, togglePlay } from "./app/store";
import { stepToChange, stepOneYear, loadChanges } from "./timeline/changes";
import { Trouble } from "./hud/Trouble";
import { yearToFrac, fracToYear } from "./timeline/timeScale";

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

export default function App() {
  const theme = useAtlas((s) => s.theme);
  const attempt = useAtlas((s) => s.attempt);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  // handle used by the screenshot/regression harness
  useEffect(() => {
    (window as unknown as { __atlasSetYear?: (y: number) => void }).__atlasSetYear = setYear;
  }, []);

  useEffect(() => {
    loadEntities()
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
        if (s.menu) store.set({ menu: null });
        else if (s.commandOpen) store.set({ commandOpen: false });
        else if (s.aboutOpen) store.set({ aboutOpen: false });
        else if (s.selection) select(null);
        else if (s.compareYear !== null) store.set({ compareYear: null });
        return;
      }
      // behind an open window or menu, keys must not move the map
      if (s.commandOpen || s.aboutOpen || s.menu) return;
      if (e.key === " " && isPressable(e.target)) return;
      if (e.key === "/") { e.preventDefault(); store.set({ commandOpen: true }); return; }
      if (e.key === "c" || e.key === "C") { e.preventDefault(); toggleCompare(); return; }
      if (e.key === " ") { e.preventDefault(); togglePlay(); return; }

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

  return (
    <div className="app">
      <HistoricalMap />
      <Compare />
      <div className="vignette" aria-hidden="true" />

      <Hud />
      <Moment />
      <MomentStrip />
      <Timeline />
      <StoryPlayer />
      <EntityPanel />

      <Tooltip />
      <Onboarding />
      <CommandPalette />
      <About />

      <Trouble />
    </div>
  );
}
