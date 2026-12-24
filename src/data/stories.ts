import { asset } from "../util";
import stories from "./stories.json";

/**
 * Guided paths. `holder` is the state the caption is about; `npm run
 * facts:check` fails if the map shows anyone else at that point in that year.
 */
export interface StoryStop {
  year: number;
  lng: number;
  lat: number;
  zoom: number;
  holder: string;
  /** what the place is called on the map */
  place?: string;
  caption: string;
  /** the article the caption comes from, if it is not `source` */
  from?: string;
  /** one surprising thing, and the article it comes from */
  fact?: string;
  source?: string;
  /** the picture in public/stories/<story>-<stop>.webp: what it shows, and who made it */
  pic?: { what: string; by: string; link: string };
}

export interface Story {
  id: string;
  title: string;
  blurb: string;
  stops: StoryStop[];
  /** the stop whose picture stands for the whole story */
  cover: number;
  /** for the first screen: a line from the middle of the story, and the button under it */
  open?: { line: string; place?: string; button: string; year: number; lng: number; lat: number; zoom?: number; /** the stop it leads to */ stop: number };
}

export const STORIES = stories as Story[];

export const picOf = (s: Story, i: number) => asset(`stories/${s.id}-${i}.webp`);
export const sourcesOf = (s: StoryStop) => [...new Set([s.source, s.from].filter((x): x is string => !!x))];

export function storyById(id: string): Story | undefined {
  return STORIES.find((s) => s.id === id);
}
