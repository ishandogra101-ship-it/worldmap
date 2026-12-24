import { useEffect, useRef } from "react";
import { picOf, sourcesOf, storyById, type StoryStop } from "../data/stories";
import { store, useAtlas, setYear, select, stepStory, stopStory } from "../app/store";
import { mapController } from "../map/HistoricalMap";
import { loadSnapshot } from "../map/borders";
import { loadManifest, nearestSnapshot } from "../data/snapshots";
import { Icon } from "../design/icons";
import { useDrag } from "../app/drag";
import { useVisit } from "../app/focus";
import { recall, remember } from "../app/kept";

/** Opens the state this stop is about, once the year's borders are in. */
async function applyFocus(stop: StoryStop): Promise<void> {
  const snap = nearestSnapshot(await loadManifest(), stop.year);
  const { fc, byGroup } = await loadSnapshot(snap.file);
  const group = fc.features.find((f) => f.properties?.__name === stop.holder)?.properties?.__group;
  const p = group ? byGroup.get(group) : undefined;
  if (store.get().year !== stop.year) return; // the reader has moved on
  select(p ? {
    kind: "polity", name: p.name, group: p.group, color: p.color,
    tier: p.tier, area: p.area, lng: stop.lng, lat: stop.lat, snapshotYear: stop.year,
  } : null);
}

export default function StoryPlayer() {
  const story = useAtlas((s) => s.story);
  return story && storyById(story.id) ? <Player /> : null;
}

function Player() {
  const box = useRef<HTMLElement | null>(null), words = useRef<HTMLDivElement | null>(null);
  useDrag(box, words, stopStory);
  useVisit(box, "story");
  const story = useAtlas((s) => s.story);
  const s = story ? storyById(story.id) : undefined;
  const index = story?.index ?? 0;
  const stop: StoryStop | undefined = s?.stops[index];
  const lastKey = useRef("");

  // arrive at the stop: year, camera, panel
  useEffect(() => {
    if (!s || !stop) return;
    const key = `${s.id}:${index}`;
    if (lastKey.current === key) return;
    lastKey.current = key;
    setYear(stop.year);
    mapController.flyTo(stop.lng, stop.lat, stop.zoom);
    void applyFocus(stop);
  }, [s, stop, index]);

  useEffect(() => {
    if (!s) { lastKey.current = ""; return; }
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      const open = store.get();
      if (open.commandOpen || open.aboutOpen || e.altKey) return;
      if (e.key === "ArrowRight") { e.preventDefault(); stepStory(1, s.stops.length); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); stepStory(-1, s.stops.length); }
      else if (e.key === "Escape") { e.preventDefault(); stopStory(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [s]);

  useEffect(() => {
    if (s && index === s.stops.length - 1 && !recall().told?.includes(s.id)) remember({ told: [...(recall().told ?? []), s.id] });
  }, [s, index]);

  if (!s || !stop) return null;
  const last = index === s.stops.length - 1;
  return (
    <aside className="story" ref={box} tabIndex={-1} aria-label={s.title}>
      <button className="sheet__grab" aria-label="Make this panel taller or shorter" onClick={() => box.current?.toggleAttribute("data-tall")} />
      <div className="story__scroll" key={index} ref={words}>
        {stop.pic && (
          <figure className="hero">
            <img src={picOf(s, index)} alt={stop.pic.what} />
            <figcaption><a className="hero__by" href={stop.pic.link} target="_blank" rel="noopener noreferrer">{stop.pic.what}. {stop.pic.by}</a></figcaption>
          </figure>
        )}
        <div className="story__words">
          <h2 className="story__title">{s.title}</h2>
          <p className="story__caption" aria-live="polite">{stop.caption}</p>
          {stop.fact && <p className="story__fact">{stop.fact}</p>}
          <p className="story__from">Read more: {sourcesOf(stop).map((t, i) => <span key={t}>{i > 0 && ", "}<a href={`https://en.wikipedia.org/wiki/${encodeURIComponent(t.replace(/ /g, "_"))}`} target="_blank" rel="noopener noreferrer">{t.replace(/ \(.*\)$/, "")}</a></span>)}</p>
        </div>
      </div>
      <button className="sheet__tool story__close" onClick={stopStory} aria-label="Leave this story"><Icon name="close" size={20} /></button>
      <div className="story__foot">
        <button className="tbtn" onClick={() => stepStory(-1, s.stops.length)} disabled={index === 0} aria-label="Back one stop"><Icon name="stepBack" size={18} /></button>
        <div className="story__marks" role="img" aria-label={`Stop ${index + 1} of ${s.stops.length}`}>
          {s.stops.map((_, i) => <i key={i} className={i === index ? "is-on" : i < index ? "is-done" : ""} />)}
        </div>
        <button className="btn" onClick={() => stepStory(1, s.stops.length)}>{last ? "More stories" : "Next"}</button>
      </div>
    </aside>
  );
}
