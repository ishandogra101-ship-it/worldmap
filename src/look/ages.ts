import type { CSSProperties } from "react";
import { asset, MIN_YEAR } from "../util";

/**
 * The six ages of the atlas, and how each one looks.
 *
 * Every age gets the night sky as somebody of that time painted it, and its own
 * sea, letters and colour on the timeline. The names are for finding your way.
 * They are not a claim that history divides cleanly.
 */
export interface Age {
  id: string;
  name: string;
  short: string;
  start: number;
  /** its colour on the timeline; white words on it stay readable */
  color: string;
  sky: { file: string; what: string; by: string; link: string };
  /** the sea: the flat colour at the coast, and how far the painted sea floor turns from its own blue */
  sea: { coast: string; turn: number; rich: number };
}

const commons = (t: string) => `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(t.replace(/ /g, "_"))}`;

export const AGES: Age[] = [
  {
    id: "ancient", name: "Ancient world", short: "Ancient", start: MIN_YEAR, color: "#9a2f17",
    sky: { file: "ancient", what: "Star ceiling in the tomb of Seti I, about 1280 BCE", by: "Photo: Carole Raddato, CC BY-SA 2.0", link: commons("KV17, the tomb of Pharaoh Seti I of the of the burial chamber, Nineteenth Dynasty, astronomical vaulted ceiling Valley of the Kings, Egypt (49845803483).jpg") },
    sea: { coast: "#2a93b0", turn: -22, rich: .1 },
  },
  {
    id: "classical", name: "Classical world", short: "Classical", start: -800, color: "#8a5a00",
    sky: { file: "classical", what: "Gold stars in the mausoleum of Galla Placidia, Ravenna, 425 to 450", by: "Photo: Petar Milošević, CC BY-SA 4.0", link: commons("Mausoleum of Galla Placidia ceiling mosaics.jpg") },
    sea: { coast: "#2f8fc0", turn: -10, rich: .1 },
  },
  {
    id: "medieval", name: "Middle Ages", short: "Medieval", start: 500, color: "#14694a",
    sky: { file: "medieval", what: "Star vault and windows of the Sainte-Chapelle, Paris, 1248", by: "Photo: Oldmanisold, CC BY-SA 4.0", link: commons("Sainte Chapelle Interior Stained Glass.jpg") },
    sea: { coast: "#2f86c4", turn: 0, rich: 0 },
  },
  {
    id: "sail", name: "Age of sail", short: "Sail", start: 1400, color: "#1f3fb0",
    sky: { file: "sail", what: "Star ceiling in the Palazzo Farnese, Caprarola, about 1575", by: "Photo: Livioandronico2013, CC BY-SA 4.0", link: commons("Fresco of costellations in Palazzo Farnese (Caprarola).jpg") },
    sea: { coast: "#2f86c4", turn: 0, rich: 0 },
  },
  {
    id: "steam", name: "Age of steam", short: "Steam", start: 1780, color: "#64308f",
    sky: { file: "steam", what: "The Starry Night by Vincent van Gogh, 1889", by: "Public domain", link: commons("Van Gogh - Starry Night - Google Art Project.jpg") },
    sea: { coast: "#3a7fb8", turn: 6, rich: -.12 },
  },
  {
    id: "modern", name: "Modern world", short: "Modern", start: 1914, color: "#a01d50",
    sky: { file: "modern", what: "The Milky Way, photographed in 2009", by: "ESO/S. Brunier, CC BY 4.0", link: "https://www.eso.org/public/images/eso0932a/" },
    sea: { coast: "#2c7fcf", turn: 10, rich: .12 },
  },
];

export const ageOf = (year: number): Age => AGES.reduce((a, b) => (year >= b.start ? b : a));

/** Small screens get the small picture. */
export const skyPicture = (a: Age): CSSProperties => ({
  backgroundImage: `image-set(url("${asset(`sky/${a.sky.file}-${Math.max(window.innerWidth, window.innerHeight) * Math.min(window.devicePixelRatio, 2) > 1300 && window.innerWidth > 700 ? "l" : "s"}.webp`)}") 1x)`,
});
