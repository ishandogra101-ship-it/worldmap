import { useEffect, useRef } from "react";
import { store, useAtlas, toggleTheme, toggleLayer, setYear, select, toggleCompare, startStory } from "../app/store";
import { midYear } from "../util";
import { STORIES } from "../data/stories";
import { Icon } from "../design/icons";
import { mapController } from "../map/HistoricalMap";
import type { Entity, LayerId } from "../types";

/**
 * Take me somewhere interesting.
 *
 * Weighted toward well-documented records so the first stop is legible, but not
 * locked to the top of the list — the point is to surface something the visitor
 * would never have thought to search for.
 */
function surprise(entities: Entity[]): Entity | null {
  const pool = entities.filter((e) => e.prominence >= 40);
  if (pool.length === 0) return null;
  const weights = pool.map((e) => Math.pow(e.prominence / 100, 0.6));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i];
    if (r <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

const LAYERS: { id: LayerId; label: string; note: string }[] = [
  { id: "political", label: "States", note: "States and their borders" },
  { id: "peoples", label: "Peoples", note: "Homelands outside any state" },
  { id: "sites", label: "Dated sites", note: "Where archaeologists dated a find" },
  { id: "labels", label: "Names", note: "Labels on the map" },
  { id: "rulers", label: "Rulers", note: "Who held power" },
  { id: "figures", label: "People", note: "Thinkers, makers, explorers" },
  { id: "cities", label: "Cities", note: "Big cities of the time" },
  { id: "events", label: "Events", note: "Battles, treaties, discoveries" },
];

export default function Hud() {
  const theme = useAtlas((s) => s.theme);
  const layers = useAtlas((s) => s.layers);
  const entities = useAtlas((s) => s.entities);
  const comparing = useAtlas((s) => s.compareYear !== null);
  const menu = useAtlas((s) => s.menu);
  const goOpen = menu === "start", layersOpen = menu === "layers";
  const setGoOpen = (on: boolean) => store.set({ menu: on ? "start" : null });
  const setLayersOpen = (on: boolean) => store.set({ menu: on ? "layers" : null });

  // a menu closed with Escape hands the focus back to its button
  const goBtn = useRef<HTMLButtonElement | null>(null), layersBtn = useRef<HTMLButtonElement | null>(null);
  const was = useRef(menu);
  useEffect(() => {
    const before = was.current;
    was.current = menu;
    if (menu || !before || document.activeElement !== document.body) return;
    (before === "start" ? goBtn : layersBtn).current?.focus();
  }, [menu]);

  const explore = () => {
    const pick = surprise(entities);
    if (!pick) return;
    const mid = pick.kind === "event" && pick.startYear === pick.endYear
      ? pick.startYear
      : midYear(pick);
    store.set({ playing: false });
    setYear(mid);
    select({ kind: "entity", entity: pick });
    mapController.frameEntity(pick);
  };

  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

  return (
    <>
      <header className="brand">
        <span className="brand__mark" aria-hidden="true"><Icon name="mark" size={26} strokeWidth={1.3} /></span>
        <span className="brand__text">
          <h1 className="brand__name">Atlas of Power</h1>
          <p className="brand__tag">The world, through time</p>
        </span>
      </header>

      <div className="hud">
        <button
          className="hud__btn hud__btn--search"
          onClick={() => store.set({ commandOpen: true })}
          aria-label="Search"
        >
          <Icon name="search" size={16} />
          <span className="hud__searchText">Search</span>
          <kbd className="hud__kbd">{isMac ? "⌘" : "Ctrl"}K</kbd>
        </button>

        <div className="hud__group">
          <button
            ref={goBtn}
            className={`hud__btn hud__icon ${goOpen ? "is-on" : ""}`}
            onClick={() => setGoOpen(!goOpen)}
            aria-label="Where to start"
            aria-expanded={goOpen}
            title="Where to start"
          >
            <Icon name="exploration" size={17} />
          </button>
          {goOpen && (
            <>
              <div className="popover-catch" onClick={() => setGoOpen(false)} />
              <div className="popover popover--wide" role="menu" aria-label="Where to start">
                <div className="eyebrow popover__title">Follow a path</div>
                {STORIES.map((s) => (
                  <button
                    key={s.id}
                    className="storyrow"
                    role="menuitem"
                    onClick={() => { setGoOpen(false); startStory(s.id); }}
                  >
                    <span className="storyrow__title">{s.title}</span>
                    <span className="storyrow__blurb">{s.blurb}</span>
                  </button>
                ))}
                <div className="popover__rule" />
                <button
                  className="storyrow"
                  role="menuitem"
                  onClick={() => { setGoOpen(false); explore(); }}
                >
                  <span className="storyrow__title">Somewhere unexpected</span>
                  <span className="storyrow__blurb">A person or event you may not know</span>
                </button>
              </div>
            </>
          )}
        </div>

        <button
          className={`hud__btn hud__icon ${comparing ? "is-on" : ""}`}
          onClick={toggleCompare}
          aria-pressed={comparing}
          aria-label="Compare two years"
          title="Compare two years"
        >
          <Icon name="compare" size={17} />
        </button>

        <div className="hud__group">
          <button
            ref={layersBtn}
            className={`hud__btn hud__icon ${layersOpen ? "is-on" : ""}`}
            onClick={() => setLayersOpen(!layersOpen)}
            aria-label="Layers"
            aria-expanded={layersOpen}
          >
            <Icon name="layers" size={17} />
          </button>
          {layersOpen && (
            <>
              <div className="popover-catch" onClick={() => setLayersOpen(false)} />
              <div className="popover" role="menu" aria-label="Layers">
                <div className="eyebrow popover__title">Layers</div>
                {LAYERS.map((l) => (
                  <button
                    key={l.id}
                    className="layerrow"
                    role="menuitemcheckbox"
                    aria-checked={layers[l.id]}
                    onClick={() => toggleLayer(l.id)}
                  >
                    <span className={`layerrow__box ${layers[l.id] ? "is-on" : ""}`}>
                      {layers[l.id] && <Icon name="chevron" size={11} />}
                    </span>
                    <span className="layerrow__text">
                      <span className="layerrow__label">{l.label}</span>
                      <span className="layerrow__note">{l.note}</span>
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <button
          className="hud__btn hud__icon"
          onClick={toggleTheme}
          aria-label={theme === "dark" ? "Switch to light" : "Switch to dark"}
        >
          <Icon name={theme === "dark" ? "sun" : "moon"} size={17} />
        </button>

        <button
          className="hud__btn hud__icon"
          onClick={() => store.set({ aboutOpen: true })}
          aria-label="About this atlas"
        >
          <Icon name="info" size={17} />
        </button>
      </div>
    </>
  );
}
