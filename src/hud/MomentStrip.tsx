import { useEffect, useMemo, useState } from "react";
import { useAtlas, select, store } from "../app/store";
import { Icon, eventIcon } from "../design/icons";
import { mapController } from "../map/HistoricalMap";
import { spanText } from "../util";
import type { Entity } from "../types";

/**
 * When the timeline lands on a year in which something big happened, say what.
 *
 * It names only things that belong to the year on screen, and it waits until
 * the year stands still, so it cannot stay behind while the map plays on.
 */
const MIN_PROMINENCE = 68;
const SETTLE_MS = 420;
/** A war is news in each of its years; something that took a century is not. */
const LONGEST = 12;

export default function MomentStrip() {
  const year = useAtlas((s) => s.year);
  const entities = useAtlas((s) => s.entities);
  // another voice is already telling the story
  const busy = useAtlas((s) => s.selection !== null || s.story !== null || s.compareYear !== null || s.playing);
  const [settled, setSettled] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setSettled(year), SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [year]);

  const moment = useMemo<Entity | null>(() => {
    let best: Entity | null = null, most = 0;
    for (const e of entities) {
      if (e.kind !== "event" || e.prominence < MIN_PROMINENCE) continue;
      if (year < e.startYear || year > e.endYear || e.endYear - e.startYear > LONGEST) continue;
      const rank = e.prominence + (e.startYear === year ? 20 : 0);
      if (rank > most) { best = e; most = rank; }
    }
    return best;
  }, [entities, year]);

  if (!moment || busy || settled !== year || dismissed === moment.id) return null;

  const open = () => {
    select({ kind: "entity", entity: moment });
    mapController.frameEntity(moment);
  };

  return (
    <div className="mstrip" role="status">
      <span className="mstrip__icon"><Icon name={eventIcon(moment.category)} size={15} /></span>
      <span className="mstrip__body">
        <span className="mstrip__year tnum">{spanText(moment)}</span>
        <span className="mstrip__title">{moment.name}</span>
      </span>
      <button className="mstrip__go" onClick={open} aria-label={`Show ${moment.name}`}>
        <span>Show me</span>
        <Icon name="arrow" size={13} />
      </button>
      <button
        className="mstrip__close"
        onClick={() => { setDismissed(moment.id); store.set({ hover: null }); }}
        aria-label="Close"
      >
        <Icon name="close" size={13} />
      </button>
    </div>
  );
}
