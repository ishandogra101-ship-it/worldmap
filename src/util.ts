export const MIN_YEAR = -3000;
export const MAX_YEAR = 2024;

declare const __BUILD_STAMP__: string;

/**
 * Resolve a path against the app base so it works locally and on Pages.
 *
 * Fetched files carry the build stamp so a rebuilt dataset actually reaches a
 * returning visitor; see vite.config.ts. Images are left alone — they are
 * content that does not change under a stable name, and a query string on a
 * portrait only costs a cache miss.
 */
export function asset(pathUnderPublic: string): string {
  const base = import.meta.env.BASE_URL || "/";
  const path = pathUnderPublic.replace(/^\//, "");
  const url = base.replace(/\/$/, "") + "/" + path;
  return /\.(json|geojson)$/.test(path) ? `${url}?v=${__BUILD_STAMP__}` : url;
}

export function formatYear(year: number): string {
  return year < 0 ? `${Math.abs(year)} BCE` : year < 1000 ? `${year} CE` : String(year);
}

/** Bare number for the big readout; the era line carries BCE/CE. */
export function yearNumber(year: number): string {
  return String(Math.abs(year));
}

export function yearSuffix(year: number): string {
  return year < 0 ? "BCE" : "CE";
}

export function formatYearShort(year: number): string {
  return year < 0 ? `${Math.abs(year)} BC` : String(year);
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

const ORDINAL = ["th", "st", "nd", "rd"];
function ordinal(n: number): string {
  const v = n % 100;
  return n + (ORDINAL[(v - 20) % 10] || ORDINAL[v] || ORDINAL[0]);
}

/** "Late 15th century" — a human descriptor beneath the year. */
export function centuryLabel(year: number): string {
  const bce = year < 0;
  const abs = Math.abs(year);
  const century = Math.floor((abs - 1) / 100) + 1;
  const within = ((abs - 1) % 100) + 1;
  let part: string;
  if (within <= 33) part = bce ? "Late" : "Early";
  else if (within <= 66) part = "Mid";
  else part = bce ? "Early" : "Late";
  return `${part} ${ordinal(century)} century${bce ? " BCE" : ""}`;
}

/**
 * Rough distance between two points on the globe, in degrees of latitude.
 *
 * Longitude is scaled by the cosine of the latitude, without which a degree
 * near the pole counts for as much as one at the equator and northern places
 * read as further apart than they are. Only ever used to order things by how
 * near they are, so the small-angle approximation costs nothing and the
 * square root is skipped.
 */
export function roughDistance(
  a: { lng: number; lat: number },
  b: { lng: number; lat: number },
): number {
  const dLat = a.lat - b.lat;
  const dLng = (a.lng - b.lng) * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  return dLat * dLat + dLng * dLng;
}

/** "1200 BCE to 900 BCE", or one year if both are the same. */
export function spanYears(a: number, b: number): string {
  return a === b ? formatYear(a) : `${formatYear(a)} to ${formatYear(b)}`;
}

/** Somebody known only by the place they died was not standing there all their life. */
export const seenFrom = (e: { startYear: number; endYear: number; placeRole?: string }) => (e.placeRole === "died" ? e.endYear : e.startYear);
export const midYear = (e: { startYear: number; endYear: number; placeRole?: string }) => Math.round((seenFrom(e) + e.endYear) / 2);

interface Alive { kind: string; startYear: number; endYear: number; placeRole?: string; ongoing?: boolean; born?: number; died?: number; living?: boolean; lifeApprox?: boolean; lifeVague?: boolean }
/**
 * The years somebody was certainly alive, for every question of who lived at the
 * same time as whom. A ruler's own dates are a reign; where the birth or the
 * death is unknown, the reign is all that is certain.
 */
export function lifeOf(e: Alive): { from: number; to: number } {
  if (e.kind !== "ruler") return { from: e.startYear, to: e.endYear };
  if (e.lifeVague) return { from: e.startYear, to: e.endYear };
  return { from: e.born ?? e.startYear, to: e.died ?? (e.living ? MAX_YEAR : e.endYear) };
}
export const aliveIn = (e: Alive, year: number) => { const l = lifeOf(e); return l.from <= year && year <= l.to; };

/** A ruler's birth and death in words, or nothing if neither is known. */
export function lifeText(e: Alive): string | null {
  if (e.kind !== "ruler" || (e.born === undefined && e.died === undefined)) return null;
  const sure = { kind: "figure", approx: e.lifeApprox, vague: e.lifeVague };
  if (e.born !== undefined && e.died !== undefined) return spanText({ ...sure, startYear: e.born, endYear: e.died });
  const only = (e.born ?? e.died)!;
  return `${e.born !== undefined ? "born" : "died"} ${spanText({ ...sure, startYear: only, endYear: only })}`;
}

/** The dates of a record as a sentence fragment, saying only what is known. */
export function spanText(e: {
  kind: string; startYear: number; endYear: number;
  ongoing?: boolean; approx?: boolean; vague?: boolean; continuing?: boolean; open?: boolean; placeRole?: string;
}): string {
  if (e.vague) {
    const c = (y: number) => {
      const n = Math.ceil(Math.abs(y) / 100);
      return `${ordinal(n)} century${y < 0 ? " BCE" : ""}`;
    };
    const a = c(e.startYear), b = c(e.endYear);
    return a === b ? a : `${a} to ${b}`;
  }
  const y = (n: number) => (n < 0 ? `${-n} BCE` : n < 1000 ? `${n} CE` : String(n));
  const about = e.approx ? "about " : "";
  if (e.open) return `began ${about}${y(e.startYear)}, no end recorded`;
  if (e.kind === "city" && e.continuing) return `since ${about}${y(e.startYear)}`;
  if (e.ongoing) return e.kind === "figure" ? `born ${about}${y(e.startYear)}` : `since ${about}${y(e.startYear)}`;
  if (e.startYear === e.endYear) return `${about}${y(e.startYear)}`;
  return `${about}${y(e.startYear)} to ${y(e.endYear)}`;
}

/** Somebody who asked their device for less movement. */
export const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
