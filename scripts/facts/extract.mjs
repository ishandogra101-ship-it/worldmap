/**
 * Turn a raw Wikidata entity into facts, or into nothing.
 *
 * The importer this replaces had an answer for every gap: no death date became
 * birth + 72, no end of reign became start + 25, no capital became the capital
 * of the ruler's nationality, two reigns became one long one. Every one of
 * those was printed as history. Here a missing value stays missing.
 *
 * Pure functions, no network, so they can be tested and re-run on saved data.
 */
const YEAR = 9; // Wikidata precision: 11 day, 10 month, 9 year, 8 decade, 7 century

/** Statements that count: preferred if any are, otherwise normal. Never deprecated. */
export function best(claims, pid) {
  const all = (claims?.[pid] ?? []).filter((s) => s.rank !== "deprecated");
  const pref = all.filter((s) => s.rank === "preferred");
  return pref.length ? pref : all;
}

/** "+1942-06-18T00:00:00Z" -> 1942; BCE is negative in the JSON with no year 0. */
export function yearOf(snak) {
  if (!snak || snak.snaktype !== "value") return null;
  const v = snak.datavalue.value;
  if (typeof v?.time !== "string") return null;
  const m = /^([+-])(\d+)-/.exec(v.time);
  if (!m) return null;
  const y = Number(m[2]) * (m[1] === "-" ? -1 : 1);
  if (!y) return null;
  if (v.precision >= YEAR) return { year: y, exact: true };
  // A century or a decade is a range, and is only ever shown as one.
  const n = v.precision === 8 ? 10 : v.precision === 7 ? 100 : 0;
  if (!n) return null;
  const a = Math.abs(y), hi = n === 100 ? Math.ceil(a / 100) * 100 : Math.floor(a / 10) * 10 + 9;
  const lo = n === 100 ? hi - 99 : hi - 9;
  return { year: y, exact: false, range: y > 0 ? [lo, hi] : [-hi, -lo] };
}

export const idOf = (snak) => (snak?.snaktype === "value" ? snak.datavalue.value.id : undefined);
const qual = (s, pid) => (s.qualifiers?.[pid] ?? [])[0];

/** A reference that names something other than "a Wikipedia said so". */
export function sourced(st) {
  return (st.references ?? []).some((r) =>
    Object.keys(r.snaks ?? {}).some((p) => !["P143", "P4656", "P813", "P887", "P3452"].includes(p)));
}

/**
 * One date, only if the record agrees with itself.
 * Sources that differ by up to three years give an approximate date; more than
 * that and there is no date to print.
 */
export function agreedDate(claims, pid) {
  const st = best(claims, pid);
  const known = st.map((s) => ({ ...yearOf(s.mainsnak), ref: sourced(s) })).filter((d) => d.year);
  if (!known.length) return { state: st.length ? "unknown" : "none" };
  const ys = known.map((d) => d.year);
  const spread = Math.max(...ys) - Math.min(...ys);
  if (spread > 3) return { state: "disputed" };
  const exact = known.filter((d) => d.exact);
  if (!exact.length) return { state: "vague", range: known[0].range };
  return { state: "ok", year: exact[0].year, approx: spread > 0 || exact.length < known.length, ref: known.some((d) => d.ref) };
}

/** A person's life. `null` means: do not publish. */
export function life(entity, thisYear) {
  const c = entity.claims;
  const born = agreedDate(c, "P569"), died = agreedDate(c, "P570");
  // Known only to the century: say the century, never a year.
  if (born.state === "vague" || died.state === "vague") {
    const a = born.range ?? (born.state === "ok" ? [born.year, born.year] : died.range);
    const b = died.range ?? (died.state === "ok" ? [died.year, died.year] : born.range);
    if (!a || !b || b[1] < a[0] || b[1] - a[0] > 220) return null;
    return { from: a[0], to: b[1], vague: true };
  }
  if (born.state !== "ok") return null;
  if (!born.ref && !died.ref) return null;
  if (died.state === "ok") {
    const span = died.year - born.year - (born.year < 0 && died.year > 0 ? 1 : 0);
    if (span < 8 || span > 115) return null;
    return { from: born.year, to: died.year, approx: born.approx || died.approx || undefined };
  }
  // No death on record. Alive is only plausible for someone born recently.
  if (died.state === "none" && thisYear - born.year <= 100) return { from: born.year, living: true };
  return null;
}

/** Each term in office on its own. Never merged, never given an invented end. */
export function terms(entity, isRulingOffice, thisYear) {
  const died = agreedDate(entity.claims, "P570");
  const out = [];
  // Every statement, not only the preferred ones: Wikidata marks a president's
  // current term as preferred, which would silently lose the earlier one.
  const held = (entity.claims?.P39 ?? []).filter((s) => s.rank !== "deprecated");
  for (const s of held) {
    const office = idOf(s.mainsnak);
    if (!office || !isRulingOffice(office)) continue;
    const a = yearOf(qual(s, "P580")), b = yearOf(qual(s, "P582"));
    if (!a?.exact) continue;
    const t = { office, realm: idOf(qual(s, "P1001")) ?? idOf(qual(s, "P642")), from: a.year };
    if (b?.exact) t.to = b.year;
    else if (qual(s, "P582")) continue;                       // an end exists but is not known
    else if (died.state === "none" && thisYear - a.year <= 60) t.current = true;
    else continue;                                            // over, and nobody recorded when
    if (t.to !== undefined && (t.to < t.from || t.to - t.from > 75)) continue;
    out.push(t);
  }
  return out.sort((x, y) => x.from - y.from);
}

/** When something happened. A long event keeps both ends. */
export function when(entity) {
  let p = agreedDate(entity.claims, "P585");
  if (p.state === "none") p = agreedDate(entity.claims, "P619"); // a launch
  if (p.state === "ok") return { from: p.year, to: p.year, approx: p.approx || undefined };
  const a = agreedDate(entity.claims, "P580"), b = agreedDate(entity.claims, "P582");
  if (a.state !== "ok") return null;
  if (b.state === "ok" && b.year >= a.year) return { from: a.year, to: b.year, approx: a.approx || b.approx || undefined };
  if (b.state === "none") return { from: a.year, openEnd: true };
  return null;
}

export function coord(entity, pid = "P625") {
  for (const s of best(entity.claims, pid)) {
    const v = s.mainsnak?.datavalue?.value;
    if (v && (v.globe ?? "").endsWith("/Q2") && Math.abs(v.latitude) <= 90) return [v.longitude, v.latitude];
  }
  return null;
}

/** The capital a state had in a given year, using the dates on the statement. */
export function capitalIn(entity, year) {
  const ok = best(entity.claims, "P36").filter((s) => {
    const a = yearOf(qual(s, "P580")), b = yearOf(qual(s, "P582"));
    return (!a || a.year <= year) && (!b || b.year >= year);
  });
  return ok.length === 1 ? idOf(ok[0].mainsnak) : undefined;
}

export const label = (e) => e.labels?.en?.value ?? e.labels?.mul?.value;
export const about = (e) => e.descriptions?.en?.value;
export const article = (e) => e.sitelinks?.enwiki?.title;
export const fame = (e) => Object.keys(e.sitelinks ?? {}).filter((k) => /^[a-z_]+wiki$/.test(k) && !/^(commons|species|wikidata|meta)wiki$/.test(k)).length;
