import { useEffect, useMemo, useState } from "react";
import { loadCover, peopleIn, type Cover } from "../data/entities";
import { regionOf } from "../data/regions";

/**
 * What the imported record actually covers.
 *
 * Counted from the published records each time they are published, so it
 * cannot drift from the data it describes. A reader who checks the map against
 * these numbers should find them agreeing.
 */
function measure(c: Cover) {
  const byRegion = new Map<string, number>();
  for (const [lng, lat, n] of c.grid) {
    const r = regionOf(lng, lat);
    byRegion.set(r, (byRegion.get(r) ?? 0) + n);
  }
  const placed = [...byRegion.values()].reduce((a, b) => a + b, 0) || 1;
  const rows = [...byRegion.entries()]
    .map(([region, n]) => ({ region, n, share: n / placed }))
    .sort((a, b) => b.n - a.n);
  // the other bias is time: 1450 is a sliver beside 1950, and that is the archive, not history
  const era = [-2000, -500, 1, 500, 1000, 1300, 1500, 1700, 1800, 1900, 1950, 2000].map((year) => ({ year, n: peopleIn(c, year) }));
  return { total: c.total, rows, since1800: c.since1800, era, eraMax: Math.max(1, ...era.map((e) => e.n)) };
}

export default function Coverage() {
  const [cover, setCover] = useState<Cover | null>(null);
  useEffect(() => { void loadCover().then(setCover); }, []);
  const got = useMemo(() => (cover ? measure(cover) : null), [cover]);
  if (!got) return null;
  const { total, rows, since1800, era, eraMax } = got;
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

  return (
    <>
      <p>
        {total.toLocaleString("en-US")} people and events from Wikidata, by region:
      </p>

      <div className="cov">
        {rows.map(({ region, n, share }) => (
          <div className="cov__row" key={region}>
            <span className="cov__name">{region}</span>
            <span className="cov__bar" aria-hidden="true">
              <span className="cov__fill" style={{ width: `${Math.max(share * 100, 0.4)}%` }} />
            </span>
            <span className="cov__pct tnum">{pct(share)}</span>
            <span className="cov__n tnum">{n.toLocaleString("en-US")}</span>
          </div>
        ))}
      </div>

      <p>
        {pct(since1800 / total)} of them fall after 1800. People alive in each of these years:
      </p>

      <div className="cov cov--era">
        {era.map(({ year, n }) => (
          <div className="cov__row" key={year}>
            <span className="cov__name tnum">
              {year < 0 ? `${Math.abs(year)} BCE` : `${year} CE`}
            </span>
            <span className="cov__bar" aria-hidden="true">
              <span className="cov__fill" style={{ width: `${Math.max((n / eraMax) * 100, 0.4)}%` }} />
            </span>
            <span className="cov__n tnum">{n.toLocaleString("en-US")}</span>
          </div>
        ))}
      </div>

      <p>
        Less on the map means less has been written down in this source. It does not mean less happened.
      </p>
    </>
  );
}
