import { useEffect } from "react";
import { setYear, startStory, store, useAtlas } from "../app/store";
import { STORIES } from "../data/stories";
import TownBox from "../here/TownBox";
import { useMyPlace } from "../here/go";
import { today } from "../game/day";

/** A different way in each day: the middle of one of our stories. */
export function openingStory() {
  const list = STORIES.filter((s) => s.open);
  return list[today() % list.length];
}

export function startAtTheMiddle(): void {
  const o = openingStory()?.open;
  if (!o) return;
  setYear(o.year);
  store.set({ opening: true });
}

/** The first screen: one line of a story, one button, and "What was here?" for your own town. */
export default function Opening() {
  const on = useAtlas((s) => s.opening);
  const year = useAtlas((s) => s.year);
  const s = openingStory(), o = s?.open;
  // dragging the year or playing is also a way in
  useEffect(() => { if (on && o && year !== o.year) store.set({ opening: false }); }, [on, o, year]);
  if (!on || !o) return null;
  return (
    <div className="opening">
      <p className="opening__line">{o.line}</p>
      <button className="btn opening__go" onClick={() => { startStory(s.id); if (o.stop) store.set({ story: { id: s.id, index: o.stop } }); }}>{o.button}</button>
      <div className="opening__here">
        <h2>What was here?</h2>
        <p>Your town, and everyone who held it.</p>
        <TownBox />
        <button className="year__all" onClick={useMyPlace}>Use my location</button>
      </div>
    </div>
  );
}
