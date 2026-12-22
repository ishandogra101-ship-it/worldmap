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
  caption: string;
}

export interface Story {
  id: string;
  title: string;
  blurb: string;
  stops: StoryStop[];
}

export const STORIES: Story[] = stories;

export function storyById(id: string): Story | undefined {
  return STORIES.find((s) => s.id === id);
}
