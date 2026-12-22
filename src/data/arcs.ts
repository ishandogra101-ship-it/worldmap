import { asset } from "../util";

/** How much land a state held, as the border source measures it. */
export interface Arc {
  /** [from year, to year, km²], in order */
  spans: Array<[number, number, number]>;
}
interface ExtentFile { parts: Record<string, Arc["spans"]>; wholes: Record<string, Arc["spans"]> }

let file: Promise<ExtentFile> | null = null;
function load(): Promise<ExtentFile> {
  if (!file) {
    file = fetch(asset("data/extent.json"))
      .then((r) => (r.ok ? r.json() : { parts: {}, wholes: {} }))
      .catch(() => ({ parts: {}, wholes: {} }));
  }
  return file;
}
/** `whole` asks for an empire with everything under it, not only its core. */
export async function arcFor(name: string, whole: boolean): Promise<Arc | null> {
  const f = await load();
  const spans = (whole ? f.wholes[name] : undefined) ?? f.parts[name] ?? f.wholes[name];
  return spans?.length ? { spans } : null;
}
