import { useEffect, useRef } from "react";
import { store, useAtlas } from "../app/store";
import { mapController } from "../map/HistoricalMap";
import { formatYear, still } from "../util";
import TownBox from "./TownBox";
import { goHere, showHolder, useMyPlace } from "./go";
import type { Holder } from "./spot";

const PACE = { slow: 3200, normal: 1900, fast: 900 };
const TRY: [string, number, number][] = [["Istanbul", 28.95, 41.01], ["Delhi", 77.21, 28.65], ["Mexico City", -99.13, 19.43], ["Jerusalem", 35.23, 31.78], ["Samarkand", 66.96, 39.65]];

const years = (h: Holder) => {
  const n = h.to - h.from + (h.from < 0 && h.to > 0 ? 0 : 1);
  return `${n.toLocaleString("en-US")} ${n === 1 ? "year" : "years"}`;
};

/** "What was here?": one spot, and everyone who held it. */
export default function HerePage() {
  const here = useAtlas((s) => s.here);
  if (!here) return (
    <div className="page">
      <h2 className="page__title">What was here?</h2>
      <p className="page__lead">Pick any place. See everyone who held it, from 3000 BCE to now.</p>
      <TownBox autoFocus />
      <button className="btn btn--quiet here__me" onClick={useMyPlace}>Use my location</button>
      <p className="page__lead">Or click any spot on the globe.</p>
      <h3 className="page__h">Good ones to start with</h3>
      <div className="here__try">{TRY.map(([n, x, y]) => <button key={n} onClick={() => void goHere(x, y, n)}>{n}</button>)}</div>
    </div>
  );
  return <Spot />;
}

function Spot() {
  const here = useAtlas((s) => s.here)!;
  const speed = useAtlas((s) => s.speed);
  const list = here.holders;
  const rows = useRef<HTMLOListElement | null>(null);

  // the pin stays for as long as this page is open
  useEffect(() => {
    mapController.overlay?.setPin({ name: here.name, lng: here.lng, lat: here.lat });
    return () => mapController.overlay?.setPin(null);
  }, [here.name, here.lng, here.lat]);

  useEffect(() => {
    if (!here.running || !list) return;
    if (store.get().year !== list[here.at].from) showHolder(here.at, true);
    let t = 0, gone = false;
    const on = () => {
      if (here.at + 1 < list.length) showHolder(here.at + 1, true);
      else store.set((s) => ({ here: s.here && { ...s.here, running: false } }));
    };
    // a holder's time on screen starts when their map is there to see
    void mapController.caughtUp().then(() => { if (!gone) t = window.setTimeout(on, PACE[speed] * (list[here.at].what === "blank" ? 0.6 : 1)); });
    return () => { gone = true; window.clearTimeout(t); };
  }, [here.running, here.at, list, speed]);

  useEffect(() => {
    rows.current?.children[here.at]?.scrollIntoView({ block: "nearest", behavior: still() ? "auto" : "smooth" });
  }, [here.at, list]);

  if (!list) return <div className="page"><h2 className="page__title">{here.name}</h2><p className="page__lead">Looking through 5,000 years</p></div>;
  const states = list.filter((h) => h.what === "state");
  const names = new Set(states.map((h) => h.name)).size;
  const longest = states.reduce<Holder | null>((a, h) => (!a || h.to - h.from > a.to - a.from ? h : a), null);
  const over = here.at === list.length - 1 && !here.running;
  return (
    <div className="page here">
      <h2 className="page__title">{here.name}</h2>
      {longest ? (
        <p className="page__lead">
          {names === 1 ? "One state has" : `${names} states have`} held this ground on our map. {names > 1 && <>The longest unbroken stretch: {longest.name}, {years(longest)}.</>}
        </p>
      ) : <p className="page__lead">No state on our map ever held this ground.</p>}
      <div className="sheet__actions">
        <button className="btn" onClick={() => (here.running ? store.set({ here: { ...here, running: false } }) : showHolder(over ? Math.max(0, list.findIndex((h) => h.what !== "blank")) : here.at, true))}>
          {here.running ? "Pause" : over ? "Play it again" : "Play"}
        </button>
        <button className="btn btn--quiet" onClick={() => store.set({ here: null })}>Try another place</button>
      </div>
      <ol className="here__list" ref={rows}>
        {list.map((h, i) => (
          <li key={h.from}>
            <button className={i === here.at ? "is-on" : ""} aria-current={i === here.at} onClick={() => showHolder(i)}
              style={{ "--c": h.what === "blank" ? "transparent" : h.color, minHeight: Math.round(44 + Math.sqrt(h.to - h.from) * 1.4) } as React.CSSProperties}>
              <b className={h.what}>{h.what === "blank" ? "Nobody on our map" : h.name}</b>
              {h.under && <small>under {h.under}</small>}
              <span>{formatYear(h.from)}{h.to !== h.from && (h.to >= 2024 ? " to now" : ` to ${formatYear(h.to)}`)}</span>
            </button>
          </li>
        ))}
      </ol>
      <p className="page__fine">
        This reads our own map, so near an old border it can be off by some kilometres. Where no state is recorded we show the people, in slanted letters.
      </p>
    </div>
  );
}
