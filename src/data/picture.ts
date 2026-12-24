import { useEffect, useState } from "react";
import type { Entity } from "../types";

/** An article's opening lines and its first picture, from Wikipedia, asked for once. */
export interface Lead { text?: string; pic?: Pic }
export interface Pic { src: string; big: string; file: string }

const got = new Map<string, Promise<Lead>>();

export function lead(title: string): Promise<Lead> {
  let p = got.get(title);
  if (!p) {
    p = fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j): Lead => {
        if (j?.type !== "standard") return {};
        const src: string | undefined = j.thumbnail?.source, whole: string | undefined = j.originalimage?.source;
        // only pictures on Wikimedia Commons are free for anybody to use
        const m = src && /\/wikipedia\/commons\/(?:thumb\/)?.\/..\/([^/?]+)/.exec(src);
        const wide = j.originalimage?.width ?? 0;
        const pic = src && whole && m && !/\.(svg|gif)$/i.test(m[1]) ? { src, big: wide > 960 ? src.replace(/\/\d+px-/, "/960px-") : wide > 500 ? src.replace(/\/\d+px-/, "/500px-") : whole, file: decodeURIComponent(m[1]) } : undefined;
        return { text: j.extract, pic };
      });
    p.catch(() => got.delete(title));
    got.set(title, p);
  }
  return p;
}

/**
 * We show no pictures of Muhammad or his family, and an article's picture cannot
 * be checked by hand. So nothing from the first century of Islam, in the lands
 * where it began, gets one.
 */
export const mayPicture = (e: Entity) => !(e.startYear < 720 && e.endYear > 560 && e.lng > 33 && e.lng < 62 && e.lat > 11 && e.lat < 39) && !/\b(muhammad|mohammed|prophet)\b/i.test(e.wp ?? "");

/** undefined while it is on its way */
export function useLead(title?: string): Lead | undefined {
  const [l, set] = useState<{ title?: string; lead?: Lead }>({});
  useEffect(() => {
    let alive = true;
    if (!title) return;
    lead(title).catch((): Lead => ({})).then((x) => { if (alive) set({ title, lead: x }); });
    return () => { alive = false; };
  }, [title]);
  return !title ? {} : l.title === title ? l.lead : undefined;
}

export interface Credit { by: string; licence: string; link: string }
const credits = new Map<string, Promise<Credit>>();
const bare = (html = "") => (new DOMParser().parseFromString(html, "text/html").body.textContent ?? "").replace(/\s+/g, " ").trim();

function credit(file: string): Promise<Credit> {
  let p = credits.get(file);
  const link = `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file)}`;
  if (!p) {
    p = fetch(`https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&prop=imageinfo&iiprop=extmetadata&iiextmetadatafilter=Artist|LicenseShortName&titles=${encodeURIComponent("File:" + file)}`)
      .then((r) => r.json())
      .then((j) => {
        const m = (Object.values(j.query.pages)[0] as any).imageinfo?.[0]?.extmetadata ?? {};
        const by = bare(m.Artist?.value).replace(/^(Unknown author)+$/i, "").slice(0, 80);
        return { by, licence: m.LicenseShortName?.value ?? "", link };
      })
      .catch(() => ({ by: "", licence: "", link }));
    credits.set(file, p);
  }
  return p;
}
export function useCredit(file?: string): Credit | null {
  const [c, set] = useState<{ file: string; c: Credit } | null>(null);
  useEffect(() => {
    let alive = true;
    if (file) void credit(file).then((x) => { if (alive) set({ file, c: x }); });
    return () => { alive = false; };
  }, [file]);
  return c && c.file === file ? c.c : null;
}
