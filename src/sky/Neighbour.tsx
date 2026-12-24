import { useMemo } from "react";
import type { Entity } from "../types";
import { formatYear } from "../util";
import { gap, strangest, whereBorn } from "./lives";
import { openLife } from "./openLife";
import { Face } from "./NameBox";
import { useLives } from "./SameSky";

/** In everybody's panel: the last person you would expect to have been alive at the same time. */
export default function Neighbour({ e }: { e: Entity }) {
  const known = e.kind === "figure" ? !e.vague && e.placeRole !== "died" : !e.lifeVague;
  const [all] = useLives(known);
  const got = useMemo(() => (all && known ? strangest(e, all) : null), [all, e, known]);
  if (!known) return null;
  if (!all) return <div className="odd odd--wait" />;
  if (!got) return null;
  const { who, year } = got, born = e.kind === "ruler" ? e.born : e.startYear, sure = !(e.kind === "ruler" ? e.lifeApprox : e.approx);
  return (
    <section className="odd">
      <h3 className="page__h">Strangest neighbour</h3>
      <button onClick={() => void openLife(who, year)}>
        <Face id={who.id} name={who.name} on={who.face} least={420} />
        <span><b>{who.name}</b><span>{[who.what, whereBorn(who) && `born in ${whereBorn(who)}`].filter(Boolean).join(", ")}</span></span>
      </button>
      <p>{born !== undefined ? <>In {formatYear(year)}, {e.name} turned {sure ? "" : "about "}{gap(born, year)} and {who.name} turned {gap(who.born, year)}.</> : <>{who.name} turned {gap(who.born, year)} in {formatYear(year)}, while {e.name} was alive.</>}</p>
    </section>
  );
}
