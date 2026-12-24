import { openPage, setYear, store, useAtlas } from "../app/store";
import { formatYear } from "../util";
import { between } from "../map/frame";
import TownBox from "../here/TownBox";
import { useMyPlace } from "../here/go";
import Marks from "../sky/Marks";
import Meet, { big, focus } from "../sky/Meet";
import { openSky, stands, useBoth } from "../sky/SameSky";
import { dayNo } from "../sky/day";
import type { Puzzle } from "../sky/lives";
import { TRY } from "../sky/try";
import PAIRS from "../sky/openers.json";

/** Another pair every day. Never the pair of a round of the game. */
const pair = () => (PAIRS as unknown as Puzzle[])[TRY ? 0 : (dayNo() - 1) % PAIRS.length];

export function startWithAPair(): void {
  setYear(pair().year);
  store.set({ opening: true });
}

/** Where the globe stands when the app opens. */
export const openingView = () => between(stands(pair().shown), [pair().stranger.lng, pair().stranger.lat]);

const leave = () => store.set({ opening: false });

/** The first screen: two people you would not think of together, and what that did to each other's time. */
export default function Opening() {
  const on = useAtlas((s) => s.opening), year = useAtlas((s) => s.year), away = useAtlas((s) => s.selection !== null || s.page !== null || s.story !== null || s.sky !== null || s.playing || s.compareYear !== null);
  const z = pair(), show = on && !away && year === z.year;
  useBoth(show ? stands(z.shown) : null, show ? [z.stranger.lng, z.stranger.lat] : null, `${show}`);
  if (!show) return null;
  return (
    <>
      <Marks light={[z.stranger.lng, z.stranger.lat]} shown={{ at: stands(z.shown), name: z.shown.name, face: big(z.shown.id), focus: focus(z.shown) }} guesses={NOBODY} over />
      <Meet z={z} place="open">
        <div className="meet__foot">
          <button className="btn" onClick={() => openSky()}>Play {TRY ? "" : "today's "}Same Sky</button>
          <button className="btn btn--quiet" onClick={() => { leave(); openPage("year"); }}>Explore {formatYear(z.year)}</button>
          <div className="opening__here">
            <h2>What was here?</h2>
            <TownBox />
            <button className="year__all" onClick={useMyPlace}>Use my location</button>
          </div>
        </div>
      </Meet>
    </>
  );
}
const NOBODY: never[] = [];
