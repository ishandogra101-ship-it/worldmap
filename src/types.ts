/** One shape for every historical actor on the map. */
export type EntityKind = "ruler" | "figure" | "event" | "city";

export interface Entity {
  id: string;
  kind: EntityKind;
  name: string;
  /** ruler -> realm, figure -> field, event -> type. */
  category?: string;
  startYear: number;
  endYear: number;
  /** rulers only, because their startYear and endYear are a reign: the years they lived, where the record gives them */
  born?: number;
  died?: number;
  living?: boolean;
  lifeApprox?: boolean;
  lifeVague?: boolean;
  /** not over yet: still alive, or still in office */
  ongoing?: boolean;
  /** the sources agree only roughly, so the dates are printed with "about" */
  approx?: boolean;
  /** known to the century only; the years are the bounds of those centuries */
  vague?: boolean;
  /** the years inside the span whichever way its vague ends fall; empty when there is no such year */
  sure?: [number, number] | [];
  /** where they lived or worked, for the years the record gives both ends of: a birthplace says nothing about where somebody was later */
  stays?: [from: number, to: number, place: string, how: "lived" | "worked", lng?: number, lat?: number][];
  /** what the coordinates mean, so a birthplace is never read as a residence */
  place?: string;
  placeRole?: "born" | "died" | "seat";
  /** the record names several capitals and does not say which was used when */
  oneOf?: boolean;
  /** some historians doubt this person lived */
  disputed?: boolean;
  /** it began in startYear, and no end is recorded */
  open?: boolean;
  office?: string;
  /** English Wikipedia article title */
  wp?: string;
  lng: number;
  lat: number;
  /**
   * 0-100 visibility proxy. Imported records derive it from Wikipedia sitelink
   * count; curated records use an editorial score. It decides marker size and
   * the zoom at which a marker appears — it is NOT a claim about importance.
   */
  prominence: number;
  /** too widespread for one spot, like a world war: listed and searchable, never pinned */
  wide?: boolean | "country";
  portrait?: string;
  portraitCredit?: string;
  description?: string;
  /**
   * Where the claim comes from. Imported records leave this out and have it
   * derived from their Wikidata QID, which saves repeating a 40-byte URL that
   * is already implied by the id on every one of tens of thousands of records.
   */
  source?: string;
  /** a city: [year, people, C for Chandler or M for Modelski] for each year it is listed */
  pops?: [number, number, "C" | "M"][];
  other?: string;
  /** a city: 2 or 3 where the source is not sure of the place */
  placeUnsure?: number;
  /** a city still inhabited today, so its end year is a bound rather than a fall */
  continuing?: boolean;
}

export interface BorderManifestEntry {
  year: number;
  file: string;
}

/** Visual weight tier for a polity, derived from its mapped area. */
export type PolityTier = 0 | 1 | 2; // 0 = major, 1 = regional, 2 = minor

/** A sovereign grouping present in one snapshot, with its label anchor. */
export interface PolitySummary {
  group: string;
  name: string;
  color: string;
  tier: PolityTier;
  lng: number;
  lat: number;
  /** planar deg^2 — relative scale only, never shown as a real area figure. */
  area: number;
  /**
   * Whether the snapshot maps a territory that *is* this realm, rather than only
   * territories that answer to it. False for a sovereign that appears purely as
   * an overlord: in 1900 the group "United Kingdom" is anchored on British
   * India, which would otherwise place the United Kingdom in South Asia.
   */
  hasHome: boolean;
  /** the middle of all its own land, which may lie in the sea */
  mid?: [number, number];
}

export interface PolitySelection {
  kind: "polity";
  name: string;
  group: string;
  /** the point the user actually asked about */
  lng: number;
  lat: number;
  subjectTo?: string;
  partOf?: string;
  color: string;
  tier: PolityTier;
  area: number;
  snapshotYear: number;
}

/** A homeland drawn where no state is recorded. */
export interface PeopleInfo {
  name: string;
  /** land: a region or state-like area with its own dates; broad: a label too wide to be one nation */
  kind: "people" | "culture" | "land" | "broad";
  from: number;
  to: number;
  lng: number;
  lat: number;
  km2: number;
  color: string;
  /** from a list of homelands that carries no dates */
  undated?: boolean;
  /** the years of the source maps that draw it */
  maps?: string;
  ohm?: string;
  qid?: string;
  wp?: string;
  /** Wikipedia's name for them, when the source uses another */
  english?: string;
}

/** A present-day town that was searched for. */
export interface PlaceSelection { kind: "place"; name: string; region: string; people: number; lng: number; lat: number }

/** Ground that radiocarbon dates to the year shown. */
export interface SiteInfo {
  name: string;
  country: string;
  sites: number;
  lab: string;
  from: number;
  to: number;
  samples: number;
  /** the source moved it to the middle of its county or province on purpose */
  blurred: boolean;
  lng: number;
  lat: number;
}

export type Selection =
  | PolitySelection
  | { kind: "people"; people: PeopleInfo; others: PeopleInfo[] }
  | { kind: "site"; site: SiteInfo }
  | {
      kind: "blank"; lng: number; lat: number; year: number;
      why: "no-source" | "not-yet" | "antarctica";
      first?: number; what?: string;
      near?: { name: string; km: number };
    }
  | PlaceSelection
  | { kind: "entity"; entity: Entity };

export type LayerId = "political" | "peoples" | "sites" | "rulers" | "figures" | "events" | "cities" | "labels";

export interface HoverInfo {
  name: string;
  subtitle?: string;
  detail?: string;
  color?: string;
  x: number;
  y: number;
  /** compare mode: what each of the two years holds under the cursor */
  rows?: Array<{ when: string; held: { name: string; group: string; color: string } | null }>;
  changed?: boolean;
}
