import { useEffect, useRef, type ReactNode } from "react";
import { asset, formatYear } from "../util";
import { gap, later, whereBorn, whole, type Known, type Puzzle } from "./lives";

export const STARS = 5;
export const big = (id: string) => asset(`meet/${id}.webp`);
/** Which part of a portrait must stay in sight when it is cut to a frame. */
export const focus = (p: Pick<Known, "face">) => (p.face ? `${p.face[0]}% ${p.face[1]}%` : "50% 14%");

export function Stars({ left }: { left: number }) {
  return (
    <span className="stars" role="img" aria-label={`${left} of ${STARS} stars`}>
      {Array.from({ length: STARS }, (_, i) => <svg key={i} viewBox="0 0 24 24" className={i < left ? "" : "is-spent"}><path d="M12 1.8 15.1 8.6 22.5 9.4 17 14.400 18.5 21.7 12 18 5.5 21.7 7 14.400 1.5 9.4 8.9 8.6Z" /></svg>)}
    </span>
  );
}

/** Two people, two lights, two lives that overlap, and the line that says it. */
export default function Meet({ z, place, children }: { z: Pick<Puzzle, "shown" | "stranger" | "line">; place: "end" | "open"; children: ReactNode }) {
  const ref = useRef<HTMLElement | null>(null);
  useEffect(() => { if (place === "end") ref.current?.focus({ preventScroll: true }); }, [place]);
  const S = z.shown, T = z.stranger, lo = Math.min(S.born[0], T.born[0]), hi = Math.max(S.died[0], T.died[0]);
  const at = (y: number) => (gap(lo, y) / gap(lo, hi)) * 100;
  const w = (a: number, b: number) => ({ left: `${at(a).toFixed(2)}%`, width: `${(at(b) - at(a)).toFixed(2)}%` });
  const from = later(S.born, T.born) ? S.born : T.born, to = later(S.died, T.died) ? T.died : S.died, both = whole(from, to);
  const [who, age, whose] = z.line, years = `${both} years`;
  // how many pixels the shared years are wide
  const wide = (at(to[0]) - at(from[0])) * (window.innerWidth - 40) / 100;
  return (
    <section ref={ref} className={`meet meet--${place}`} tabIndex={-1} aria-label={`${S.name} and ${T.name}`}>
      <One p={S} side="one" /><div className="meet__window" aria-hidden="true" /><One p={T} side="two" />
      <div className="meet__end">
        <p className="meet__line">{who} was {age} when {whose} died.</p>
        <div className="meet__lives" role="img" aria-label={`${S.name} lived ${S.born[0]} to ${S.died[0]}. ${T.name} lived ${T.born[0]} to ${T.died[0]}. Both were alive for ${years}.`}>
          <span className="meet__both" style={w(from[0], to[0])}><b>{wide > 58 ? years : both}{wide > 235 && <small> under the same sky</small>}</b></span>
          {([[S, "one"], [T, "two"]] as const).map(([p, c]) => (
            <span key={c} className={`meet__bar meet__bar--${c}`} style={w(p.born[0], p.died[0])}><i>{formatYear(p.born[0])}</i><b>{p.name}</b><i>{formatYear(p.died[0])}</i></span>
          ))}
        </div>
        {children}
        <p className="meet__from">
          Dates from Wikidata: <Out to={`https://www.wikidata.org/wiki/${S.id}`}>{S.name}</Out>, <Out to={`https://www.wikidata.org/wiki/${T.id}`}>{T.name}</Out>.
          {" "}Portraits: <Out to={S.pic[2]}>{S.pic[0]}, {S.pic[1]}</Out>; <Out to={T.pic[2]}>{T.pic[0]}, {T.pic[1]}</Out>.
        </p>
      </div>
    </section>
  );
}

const Out = ({ to, children }: { to: string; children: ReactNode }) => <a href={to} target="_blank" rel="noopener noreferrer">{children}</a>;
const One = ({ p, side }: { p: Known; side: "one" | "two" }) => (
  <figure className={`meet__${side}`}><img src={big(p.id)} alt="" style={{ objectPosition: focus(p) }} /><figcaption><b>{p.name}</b><span>{whereBorn(p) && `Born in ${whereBorn(p)}`}</span></figcaption></figure>
);
