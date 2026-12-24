import type { Ask, Cut } from "./cut.worker";
export type { Cut } from "./cut.worker";

let worker: Worker | null = null, last = 0;
const waiting = new Map<number, { done: (c: Cut) => void; fail: (e: Error) => void }>();

/** Asks the worker for shapes ready to be drawn. */
export function cut(ask: Ask): Promise<Cut> {
  if (!worker) {
    worker = new Worker(new URL("./cut.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<{ id: number; cut?: Cut; error?: string }>) => {
      const w = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (e.data.cut) w?.done(e.data.cut); else w?.fail(new Error(e.data.error));
    };
  }
  const id = ++last;
  return new Promise((done, fail) => { waiting.set(id, { done, fail }); worker!.postMessage({ ...ask, id }); });
}
