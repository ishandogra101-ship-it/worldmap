import { useEffect, useRef } from "react";
import { storyById, type StoryStop } from "../data/stories";
import { store, useAtlas, setYear, select, stepStory, stopStory } from "../app/store";
import { mapController } from "../map/HistoricalMap";
import { loadSnapshot } from "../map/borders";
import { loadManifest, nearestSnapshot } from "../data/snapshots";
import { Icon } from "../design/icons";
import { formatYear } from "../util";

/** Opens the state this stop is about, once the year's borders are in. */
async function applyFocus(stop: StoryStop): Promise<void> {
  // on a phone the panel would sit on top of the caption
  if (window.matchMedia("(max-width: 760px)").matches) { select(null); return; }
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
      if (open.menu || open.commandOpen || open.aboutOpen || e.altKey) return;
      if (e.key === "ArrowRight") { e.preventDefault(); stepStory(1, s.stops.length); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); stepStory(-1, s.stops.length); }
      else if (e.key === "Escape") { e.preventDefault(); stopStory(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [s]);

  if (!s || !stop) return null;
  const last = index === s.stops.length - 1;

  return (
    <aside className="story" aria-label={s.title}>
      <div className="story__head">
        <span className="eyebrow">{s.title}</span>
        <button className="story__close" onClick={stopStory} aria-label="Leave this story">
          <Icon name="close" size={12} />
        </button>
      </div>

      <p className="story__caption">{stop.caption}</p>

      <div className="story__foot">
        <div className="story__marks" aria-hidden="true">
          {s.stops.map((st, i) => (
            <button
              key={i}
              className={`story__mark ${i === index ? "is-on" : ""} ${i < index ? "is-done" : ""}`}
              onClick={() => store.set({ story: { id: s.id, index: i } })}
              title={formatYear(st.year)}
              tabIndex={-1}
            />
          ))}
        </div>
        <div className="story__nav">
          <button
            className="tbtn"
            onClick={() => stepStory(-1, s.stops.length)}
            disabled={index === 0}
            aria-label="Previous"
          >
            <Icon name="stepBack" size={14} />
          </button>
          <button className="btn btn--quiet" onClick={() => stepStory(1, s.stops.length)}>
            {last ? "Finish" : "Next"}
            {!last && <Icon name="chevron" size={13} />}
          </button>
        </div>
      </div>
    </aside>
  );
}
