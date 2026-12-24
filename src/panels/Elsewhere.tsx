import { useEffect, useMemo, useState } from "react";
import { elsewhere, landsOf, type Land } from "../data/elsewhere";
import { regionOf } from "../data/regions";
import { reignsIn, type Reign } from "../data/reigns";
import { loadManifest, nearestSnapshot } from "../data/snapshots";
import { loadSnapshot, namesOf } from "../map/borders";
import { showState } from "../map/goTo";
import { formatYear } from "../util";
import { Line, Section } from "./parts";

/** The rest of the world in the year you are in: a way out of every page. */
export default function Elsewhere({ at, not = "", year }: { at: { lng: number; lat: number }; /** the state being read about */ not?: string; year: number }) {
  const [got, set] = useState<{ year: number; lands: Land[]; reigns: Reign[]; covers: (name: string) => Set<string> } | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const file = nearestSnapshot(await loadManifest(), year).file;
      const [{ fc }, reigns] = await Promise.all([loadSnapshot(file), reignsIn(year).catch((): Reign[] => [])]);
      if (alive) set({ year, lands: landsOf(fc), reigns, covers: (n) => namesOf(fc, n) });
    })().catch(() => {});
    return () => { alive = false; };
  }, [year]);
  const rows = useMemo(() => got && elsewhere(got.lands, got.reigns, got.lands.find((l) => l.name === not)?.region ?? regionOf(at.lng, at.lat), not, got.covers), [got, at.lng, at.lat, not]);
  if (!got || !rows?.length) return null;
  return (
    <Section title={`Elsewhere in ${formatYear(got.year)}`}>
      {rows.map(({ region, land, ruler }) => land
        ? <Line key={region} color={land.color} name={land.name} note={ruler && `Under ${ruler.name}`} end={region} onClick={() => void showState(land.name, got.year)} />
        : <p key={region} className="erow erow--none"><span className="erow__name">No state on the map</span><span className="erow__years">{region}</span></p>)}
    </Section>
  );
}
