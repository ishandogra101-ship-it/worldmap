import { NAME } from "../name";
import { comparePair, openPage, PAIRS, store, useAtlas } from "../app/store";
import { mapController } from "../map/HistoricalMap";
import { closeSky, openSky } from "../sky/SameSky";
import { openHere } from "../here/go";
import { somewhere } from "./surprise";

export function startCompare() {
  if (store.get().compareYear !== null) { store.set({ compareYear: null }); return; }
  comparePair(PAIRS[0]);
  mapController.flyTo(PAIRS[0].lng, PAIRS[0].lat, PAIRS[0].zoom);
}

/** The name and the ways in. One row on a wide screen, a bar at the bottom on a phone. */
export default function Top() {
  const page = useAtlas((s) => s.page);
  const comparing = useAtlas((s) => s.compareYear !== null);
  const playing = useAtlas((s) => s.sky !== null);
  const go = (f: () => void) => () => { if (store.get().sky) closeSky(); f(); };
  return (
    <header className="top">
      <h1 className="top__name"><button onClick={go(() => { store.set({ selection: null, page: null, story: null, here: null, compareYear: null, playing: false, followed: null }); mapController.home(); })}>{NAME}</button></h1>
      <nav className="top__nav" aria-label="Main">
        <button className="nav" onClick={go(() => store.set({ commandOpen: true }))}>Search</button>
        <button className="nav" aria-expanded={page === "here"} onClick={go(() => (page === "here" ? store.set({ page: null, here: null }) : openHere()))}>What was here?</button>
        <button className="nav nav--hot" onClick={go(() => void somewhere())}>Surprise me</button>
        <button className="nav" aria-expanded={page === "stories"} onClick={go(() => openPage("stories"))}>Stories</button>
        <button className="nav nav--wide" aria-pressed={playing} onClick={() => (playing ? closeSky() : openSky())}>Same Sky</button>
        <button className="nav nav--wide" aria-pressed={comparing} onClick={go(startCompare)}>Compare</button>
        <button className="nav" aria-expanded={page === "more"} onClick={go(() => openPage("more"))}>More</button>
      </nav>
    </header>
  );
}
