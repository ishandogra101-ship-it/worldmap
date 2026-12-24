import { asset } from "../util";

const TRIES = 3;
/** A slow phone may take a minute over a big file, so only silence counts as failure. */
const SILENCE_MS = 20_000;

/** A file that is not there will not be there on a second try either. */
class Missing extends Error {}

async function once<T>(path: string): Promise<T> {
  const stop = new AbortController();
  let timer = window.setTimeout(() => stop.abort(), SILENCE_MS);
  try {
    const res = await fetch(asset(path), { signal: stop.signal });
    if (!res.ok) throw res.status === 404 ? new Missing(path) : new Error(`${path}: ${res.status}`);
    if (!res.body) return (await res.json()) as T;
    const reader = res.body.getReader(), text = new TextDecoder();
    let out = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => stop.abort(), SILENCE_MS);
      out += text.decode(value, { stream: true });
    }
    return JSON.parse(out + text.decode()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

/** A data file, asked for again if the connection drops. Throws when it will not come. */
export async function getJson<T>(path: string): Promise<T> {
  for (let n = 1; ; n++) {
    try {
      return await once<T>(path);
    } catch (e) {
      if (e instanceof Missing || n >= TRIES) throw e;
      await new Promise((r) => window.setTimeout(r, 500 * n * n));
    }
  }
}

/** Loads something once and keeps it, but forgets a failure so it can be asked for again. */
export function keep<T>(load: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | null = null;
  return () => {
    if (!p) { p = load(); p.catch(() => { p = null; }); }
    return p;
  };
}
