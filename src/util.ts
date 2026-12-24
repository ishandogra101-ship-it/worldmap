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
export const midYear = (e: { startYear: number; endYear: number; placeRole?: string; sure?: number[] }) => (e.sure?.length ? Math.round((e.sure[0] + e.sure[1]) / 2) : Math.round((seenFrom(e) + e.endYear) / 2)) || 1;
/**
 * Whether this belongs in one exact year. "15th century" does not say that
 * somebody was alive in 1450, so with vague dates only the years that hold
 * whichever way the dates fall count, and sometimes there are none.
 */
export function wasIn(e: { startYear: number; endYear: number; placeRole?: string; sure?: number[] }, year: number): boolean {
  if (!e.sure) return seenFrom(e) <= year && year <= e.endYear;
  return e.sure.length > 0 && e.sure[0] <= year && year <= e.sure[1] && (e.placeRole !== "died" || year === e.endYear);
}

type Stay = [from: number, to: number, place: string, how: "lived" | "worked", lng?: number, lat?: number];
/**
 * Where somebody is shown in one year, and what the source says about them and
 * that place. A birthplace is all that is known of most people, and then the
 * words are "born here": nobody is said to have been where no source puts them.
 */
export function placeIn(e: { kind: string; lng: number; lat: number; place?: string; placeRole?: string; stays?: Stay[] }, year: number): { lng: number; lat: number; words: string; stay?: Stay } {
  const stay = e.stays?.find((s) => s[0] <= year && year <= s[1] && s[4] !== undefined);
  if (stay) return { lng: stay[4]!, lat: stay[5]!, words: `${stay[3]} here then`, stay };
  return { lng: e.lng, lat: e.lat, words: e.kind !== "figure" ? "" : e.placeRole === "died" ? "died here" : "born here" };
}
/** "worked in Rome from 1508 to 1512" */
export const stayText = (s: Stay) => `${s[3]} in ${s[2]} ${s[0] === s[1] ? `in ${formatYear(s[0])}` : `from ${formatYear(s[0])} to ${formatYear(s[1])}`}`;

interface Alive { kind: string; sure?: number[]; startYear: number; endYear: number; placeRole?: string; ongoing?: boolean; born?: number; died?: number; living?: boolean; lifeApprox?: boolean; lifeVague?: boolean }
/**
 * The years somebody was certainly alive, for every question of who lived at the
 * same time as whom. A ruler's own dates are a reign; where the birth or the
 * death is unknown, the reign is all that is certain.
 */
export function lifeOf(e: Alive): { from: number; to: number } {
  if (e.kind !== "ruler" || e.lifeVague || e.lifeApprox) return e.sure ? { from: e.sure[0] ?? Infinity, to: e.sure[1] ?? -Infinity } : { from: e.startYear, to: e.endYear };
  return { from: e.born ?? e.startYear, to: e.died ?? (e.living ? MAX_YEAR : e.endYear) };
}
export const aliveIn = (e: Alive, year: number) => { const l = lifeOf(e); return l.from <= year && year <= l.to; };

/** "aged 54", from the year of birth alone, so it can be one too many. Nothing when the birth is not known well enough. */
export function ageIn(e: Alive & { approx?: boolean; vague?: boolean }, year: number): string {
  const ruler = e.kind === "ruler", born = ruler ? e.born : e.startYear;
  if (born === undefined || born > year || (ruler ? e.lifeVague : e.vague)) return "";
  const n = year - born - (born < 0 && year > 0 ? 1 : 0);
  return n === 0 ? "born that year" : `${(ruler ? e.lifeApprox : e.approx) ? "about" : "aged"} ${n}`;
}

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
