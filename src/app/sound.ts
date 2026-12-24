import { ageOf } from "../look/ages";
import { asset } from "../util";
import { recall, watchMem } from "./kept";
import { lookYear, store } from "./store";

/**
 * A quiet real recording for each age, off until somebody asks for it.
 * They are sounds of today from places that could have sounded the same: a wood
 * fire, field crickets, church bells, the sea, a steam engine, a street.
 */
export const SOUNDS: Record<string, { what: string; link: string }> = {
  ancient: { what: "A wood fire", link: "https://bigsoundbank.com/big-branching-fire-2-s0988.html" },
  classical: { what: "Field crickets at night", link: "https://bigsoundbank.com/campaign-at-night-4-s1880.html" },
  medieval: { what: "Four church bells", link: "https://bigsoundbank.com/4-church-bells-s0829.html" },
  sail: { what: "The sea, with terns", link: "https://bigsoundbank.com/sea-waves-and-seagulls-s0267.html" },
  steam: { what: "A steam train", link: "https://bigsoundbank.com/steam-locomotive-1-s3016.html" },
  modern: { what: "A street near Paris", link: "https://bigsoundbank.com/rue-d-aubervilliers-s2722.html" },
};

const LOUD = 0.4;
let ctx: AudioContext | null = null;
let now: { id: string; gain: GainNode; src: AudioBufferSourceNode } | null = null;
const loaded = new Map<string, Promise<AudioBuffer>>();

function hush(n: NonNullable<typeof now>, s: number) {
  n.gain.gain.cancelScheduledValues(ctx!.currentTime);
  n.gain.gain.setTargetAtTime(0, ctx!.currentTime, s / 3);
  n.src.stop(ctx!.currentTime + s * 1.6);
}

async function tune() {
  const on = recall().sound && !document.hidden;
  if (!on) { if (now) { hush(now, 0.6); now = null; } return; }
  const id = ageOf(lookYear(store.get())).id;
  if (now?.id === id) return;
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
  if (!loaded.has(id)) loaded.set(id, fetch(asset(`sound/${id}.mp3`)).then((r) => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then((b) => ctx!.decodeAudioData(b)));
  let buffer: AudioBuffer;
  try { buffer = await loaded.get(id)!; } catch { loaded.delete(id); return; }
  if (!recall().sound || document.hidden || ageOf(lookYear(store.get())).id !== id || now?.id === id) return;
  const src = ctx.createBufferSource(), gain = ctx.createGain();
  src.buffer = buffer; src.loop = true;
  // an mp3 carries a little silence at both ends
  src.loopStart = 0.06; src.loopEnd = buffer.duration - 0.06;
  gain.gain.value = 0;
  gain.gain.setTargetAtTime(LOUD, ctx.currentTime, 0.8);
  src.connect(gain).connect(ctx.destination);
  src.start(0, 0.06);
  if (now) hush(now, 2);
  now = { id, gain, src };
}

export function startSound(): () => void {
  let id = "";
  let wait = 0;
  const later = () => { window.clearTimeout(wait); wait = window.setTimeout(() => void tune(), 250); };
  const stop = [
    store.subscribe(() => { const a = ageOf(lookYear(store.get())).id; if (a !== id) { id = a; later(); } }),
    watchMem(() => void tune()),
  ];
  // a browser stays silent until the page is touched
  const touch = () => { if (recall().sound) { if (ctx?.state === "suspended") void ctx.resume(); void tune(); } };
  window.addEventListener("pointerdown", touch, { once: true });
  document.addEventListener("visibilitychange", tune);
  return () => { stop.forEach((f) => f()); window.clearTimeout(wait); window.removeEventListener("pointerdown", touch); document.removeEventListener("visibilitychange", tune); };
}
