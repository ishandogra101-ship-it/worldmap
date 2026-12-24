import { useEffect, useMemo, useRef, useState } from "react";
import { say } from "../app/store";
import { recall, remember } from "../app/kept";
import { NAME } from "../name";
import { asset, formatYear } from "../util";
import { ageOf } from "../look/ages";
import { chain } from "./chain";
import { gap, type Life } from "./lives";
import { openLife } from "./openLife";
import NameBox, { Face } from "./NameBox";
import { useLives } from "./SameSky";
import { TRY as COPY } from "./try";

const NOW = new Date().getFullYear(), NEWTON = "Q935";
/** Newton, Leonardo, Cleopatra, Ashoka, Confucius. Their names come from the data. */
const TRY = ["Q935", "Q762", "Q635", "Q8589", "Q4604"];

/** "How far are you from Newton?": lives that hand over to each other, from the reader's own back to anybody's. */
export default function Far() {
  const [all, lost] = useLives();
  const [typed, setTyped] = useState(String(recall().birth ?? ""));
  const [goalId, setGoal] = useState(NEWTON);
  const born = /^\d{4}$/.test(typed) && +typed >= NOW - 110 && +typed <= NOW ? +typed : null;
  const goal = all?.find((p) => p.id === goalId);
  const way = useMemo(() => (all && goal && born ? chain(all, born, goal) : undefined), [all, goal, born]);
  return (
    <div className="page far">
      <h2 className="page__title">How far are you from {goal?.name ?? "Isaac Newton"}?</h2>
      <p className="page__lead">Follow lives back through time. Each one overlaps the next by five years or more, so they could have met.</p>
      <label className="far__born"><span>The year you were born</span>
        <input inputMode="numeric" maxLength={4} placeholder="2001" value={typed} onChange={(e) => { const v = e.target.value.replace(/\D/g, ""); setTyped(v); if (/^\d{4}$/.test(v) && +v >= NOW - 110 && +v <= NOW) remember({ birth: +v }); }} />
      </label>
      {typed.length === 4 && !born && <p className="page__fine">Type a year from {NOW - 110} to {NOW}.</p>}
      <NameBox all={all} lost={lost} not={NONE} label="Pick anyone in history" placeholder="Pick anyone in history" onPick={(p) => setGoal(p.id)} />
      {!born && <><h3 className="page__h">Or try</h3><div className="here__try">{TRY.map((id) => all?.find((p) => p.id === id)).map((p) => p && <button key={p.id} aria-pressed={p.id === goalId} onClick={() => setGoal(p.id)}>{p.name}</button>)}</div></>}
      {born && goal && way && <Chain born={born} goal={goal} way={way} />}
      {born && goal && way === null && <p className="page__lead">No chain reaches {goal.name}. Somewhere on the way there is nobody whose dates we know well enough.</p>}
    </div>
  );
}
const NONE = new Set<string>();

const title = (way: Life[]) => (way.length === 1 ? `You and ${way[0].name} were alive at the same time` : way.length === 2 ? "One life between you" : `${way.length - 1} lives between you`);
const turned = (older: Life, year: number) => `${older.about ? "about " : ""}${gap(older.born, year)}`;

function Chain({ born, goal, way }: { born: number; goal: Life; way: Life[] }) {
  const lo = Math.min(...way.map((p) => p.born)), hi = NOW;
  const w = (a: number, b: number) => ({ left: `${((gap(lo, a) / gap(lo, hi)) * 100).toFixed(2)}%`, width: `${Math.max(1, (gap(a, b) / gap(lo, hi)) * 100).toFixed(2)}%` });
  const top = useRef<HTMLHeadingElement>(null);
  // on a phone the answer starts below the fold
  useEffect(() => { if (top.current && top.current.getBoundingClientRect().top > window.innerHeight - 220) top.current.closest(".chain")?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }, [born, goal]);
  return (
    <section className="chain" aria-live="polite">
      <h3 className="chain__title" ref={top}>{title(way)}</h3>
      <ol>
        <li><div className="chain__say"><span className="tinyface chain__you">You</span><p><b>You</b><span>born {born}</span></p></div><div className="lives__line"><i className="bar bar--shown" style={w(born, NOW)} /></div></li>
        {way.map((p, i) => {
          const y = i ? way[i - 1].born : born, before = i ? way[i - 1].name : null;
          return (
            <li key={p.id}>
              <button className="chain__say" disabled={COPY} onClick={() => void openLife(p)}>
                <Face id={p.id} name={p.name} on={p.face} />
                <p><b>{p.name}</b><span>{p.about ? "about " : ""}{p.born < 0 ? `${formatYear(p.born)} to ${formatYear(p.died)}` : `${p.born} to ${p.died}`}</span>
                  {p.born > y ? <small>Born {gap(y, p.born)} years after {before ?? "you"}</small> : <small>Turned {turned(p, y)} in the year {before ? `${before} was` : "you were"} born</small>}</p>
              </button>
              <div className="lives__line"><i className={`bar ${p.id === goal.id ? "bar--goal" : ""}`} style={w(p.born, p.died)} /></div>
            </li>
          );
        })}
      </ol>
      <button className="btn" onClick={() => void picture(born, way)}>Share as a picture</button>
      <p className="page__fine">Birth and death years from Wikidata.{COPY ? "" : " Press a name to see that life on the map."}</p>
    </section>
  );
}

const img = (src: string) => new Promise<HTMLImageElement | null>((done) => { const i = new Image(); i.onload = () => done(i); i.onerror = () => done(null); i.src = src; });

/** The chain as a picture: drawn here, on the reader's own device. */
async function picture(born: number, way: Life[]): Promise<void> {
  const W = 1080, H = 1350, c = document.createElement("canvas"), x = c.getContext("2d")!;
  c.width = W; c.height = H;
  await Promise.all(["60px 'Rozha One'", "700 34px 'Alegreya Sans'"].map((f) => document.fonts.load(f).catch(() => [])));
  const goal = way[way.length - 1], [back, ...faces] = await Promise.all([img(asset(`sky/${ageOf(goal.born).sky.file}-s.webp`)), ...way.map((p) => (p.face ? img(asset(`portraits/${p.id}.jpg`)) : null))]);
  x.fillStyle = "#0f1f63"; x.fillRect(0, 0, W, H);
  if (back) { const k = Math.max(W / back.width, H / back.height); x.globalAlpha = 0.55; x.drawImage(back, (W - back.width * k) / 2, (H - back.height * k) / 2, back.width * k, back.height * k); x.globalAlpha = 1; }
  const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "rgba(6,12,52,.86)"); g.addColorStop(0.5, "rgba(6,12,52,.66)"); g.addColorStop(1, "rgba(6,12,52,.9)"); x.fillStyle = g; x.fillRect(0, 0, W, H);
  const fit = (t: string, font: (n: number) => string, n: number, wide: number) => { do x.font = font(n--); while (x.measureText(t).width > wide && n > 16); };
  const bold = (n: number) => `${n}px 'Rozha One'`, text = (n: number) => `700 ${n}px 'Alegreya Sans'`;
  x.textBaseline = "alphabetic"; x.fillStyle = "#ffc93c";
  const head = way.length === 1 ? "The same time as" : way.length === 2 ? "One life away from" : `${way.length - 1} lives away from`;
  fit(head, bold, 84, W - 120); x.fillText(head, 60, 130);
  fit(goal.name, bold, 104, W - 120); x.fillText(goal.name, 60, 238);
  const rows = [{ name: "Me", a: born, z: NOW, face: null as HTMLImageElement | null, me: true, about: false }, ...way.map((p, i) => ({ name: p.name, a: p.born, z: p.died, face: faces[i], me: false, about: p.about }))];
  const top = 300, step = Math.min(150, (H - top - 110) / rows.length), lo = Math.min(...rows.map((r) => r.a)), all = gap(lo, NOW), bar = Math.min(54, step * 0.42), r0 = Math.min(46, step * 0.34);
  rows.forEach((r, i) => {
    const y = top + step * i + step / 2, a = 60 + (gap(lo, r.a) / all) * (W - 120), z = 60 + (gap(lo, r.z) / all) * (W - 120);
    if (i) { const p = rows[i - 1], from = 60 + (gap(lo, Math.max(p.a, r.a)) / all) * (W - 120), to = 60 + (gap(lo, Math.min(p.z, r.z)) / all) * (W - 120); x.fillStyle = "rgba(255,243,207,.3)"; x.fillRect(from, y - step, Math.max(3, to - from), step); }
    x.fillStyle = r.me ? "#ffc93c" : i === rows.length - 1 ? "#ff7a5c" : "#9fb4f5"; x.fillRect(a, y - bar / 2, Math.max(5, z - a), bar);
    const label = r.me ? `Me, born ${born}` : `${r.name}, ${r.about ? "about " : ""}${r.a < 0 ? formatYear(r.a) : r.a} to ${r.z < 0 ? formatYear(r.z) : r.z}`;
    const face = r.face ? r0 * 2 + 14 : 0;
    // beside the bar, on the side with more room; on the bar itself only if the bar is the widest of the three
    const after = W - 48 - z, before = a - 48, on = z - a - 24, room = Math.max(after, before, on);
    fit(label, text, Math.min(36, step * 0.3), room - face);
    const wide = x.measureText(label).width + face, lx = room === on ? 0 : after >= wide || after >= before ? z + 18 : a - 18 - wide;
    if (r.face) { const cx = (lx || a + 10) + r0, side = Math.min(r.face.width, r.face.height); x.save(); x.beginPath(); x.arc(cx, y, r0, 0, 7); x.clip(); x.drawImage(r.face, (r.face.width - side) / 2, 0, side, side, cx - r0, y - r0, r0 * 2, r0 * 2); x.restore(); }
    x.fillStyle = lx ? "#fff6dc" : "#06102f"; x.fillText(label, (lx || a + 10) + face, y + 11);
  });
  x.fillStyle = "#fff6dc"; x.font = bold(38); x.fillText(NAME, 60, H - 44);
  const blob = await new Promise<Blob | null>((d) => c.toBlob(d, "image/png"));
  if (!blob) return;
  const file = new File([blob], "how-far.png", { type: "image/png" });
  if (navigator.canShare?.({ files: [file] }) && window.matchMedia("(pointer: coarse)").matches) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if ((e as Error).name === "AbortError") return; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  say("Saved as a picture");
}
