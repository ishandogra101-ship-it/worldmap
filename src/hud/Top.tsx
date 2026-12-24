import { NAME } from "../name";
import { openPage, store, toggleCompare, useAtlas } from "../app/store";
import { mapController } from "../map/HistoricalMap";
import { somewhere } from "./surprise";

/** The name and the ways in. One row on a wide screen, a bar at the bottom on a phone. */
export default function Top() {
  const page = useAtlas((s) => s.page);
  const comparing = useAtlas((s) => s.compareYear !== null);
  return (
    <header className="top">
      <h1 className="top__name"><button onClick={() => { store.set({ selection: null, page: null, story: null }); mapController.home(); }}>{NAME}</button></h1>
      <nav className="top__nav" aria-label="Main">
        <button className="nav" onClick={() => store.set({ commandOpen: true })}>Search</button>
        <button className="nav" aria-expanded={page === "stories"} onClick={() => openPage("stories")}>Stories</button>
        <button className="nav nav--hot" onClick={() => void somewhere()}>Surprise me</button>
        <button className="nav" aria-pressed={comparing} onClick={toggleCompare}>Compare</button>
        <button className="nav" aria-expanded={page === "more"} onClick={() => openPage("more")}>More</button>
      </nav>
    </header>
  );
}
