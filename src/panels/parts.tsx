import type { ReactNode } from "react";
import { store, select, setYear } from "../app/store";
import { Icon, eventIcon } from "../design/icons";
import { hasFace } from "../data/faces";
import { useOpening } from "../data/picture";
import { mapController } from "../map/HistoricalMap";
import { stateHolding } from "../map/pick";
import type { HeldBy } from "../map/pointLookup";
import { Face } from "../sky/NameBox";
import { formatYear, midYear, seenFrom, spanText, wasIn } from "../util";
import type { Entity } from "../types";

/** The pieces every page beside the globe is made of. */

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="sheet__section">
      <h3 className="sheet__sectionTitle">{title}</h3>
      <div className="sheet__rows">{children}</div>
    </section>
  );
}

export function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="sheet__row">
      <span className="sheet__rowLabel">{label}</span>
      <span className="sheet__rowValue">{value}</span>
    </div>
  );
}

export function Out({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className="sheet__link">{children} <Icon name="arrow" size={13} /></a>;
}

/** The opening of the article, credited where it stands. */
export function Wiki({ title, instead }: { title?: string; instead?: string }) {
  const text = useOpening(title);
  if (!text?.length) return (
    <>
      {instead && <p className="sheet__prose">{instead}</p>}
      {title && text && <p className="sheet__fine"><Article title={title}>Read on Wikipedia</Article></p>}
    </>
  );
  return (
    <div className="wiki">
      {text.map((t, i) => <p key={i} className="sheet__prose">{t}</p>)}
      <p className="sheet__fine">From Wikipedia, CC BY-SA 4.0. <Article title={title!}>Read the whole article</Article></p>
    </div>
  );
}
const Article = ({ title, children }: { title: string; children: ReactNode }) => <a href={`https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`} target="_blank" rel="noopener noreferrer">{children}</a>;

/** The year stays as it is if this was already there in it. Otherwise the page would show a year without it. */
export const stay = (e: Entity): number => { const y = store.get().year; return wasIn(e, y) ? y : e.kind === "event" ? e.startYear : e.kind === "ruler" ? e.sure?.[0] ?? seenFrom(e) : midYear(e); };


/** Opens a person or an event, and goes to where and when it was. */
export function goTo(e: Entity): void {
  setYear(stay(e));
  select({ kind: "entity", entity: e });
  mapController.frameEntity(e);
}

/** The state that holds a spot in a year, opened. */
export async function openThere(lng: number, lat: number, year: number): Promise<void> {
  const held = await stateHolding(lng, lat, year);
  setYear(year);
  if (held) select(held);
}


/** One line of a list: a face, a sign or a colour, a name with a short note under it, and something short at the end. */
export function Line({ e, color, name, note, end, onClick }: { e?: Pick<Entity, "id" | "kind" | "name" | "category">; color?: string; name: string; note?: string; end?: string; onClick: () => void }) {
  const id = e?.id.split("#")[0] ?? "", person = e?.kind === "ruler" || e?.kind === "figure";
  return (
    <button className="erow" onClick={onClick}>
      {color && <i className="chip" style={{ background: color }} />}
      {person && <Face id={id} name={name} on={hasFace(id)} />}
      {e && !person && <span className="search__pic"><Icon name={eventIcon(e.category)} size={17} /></span>}
      <span className="erow__name">{name}{note && <small>{note}</small>}</span>
      {end && <span className="erow__years tnum">{end}</span>}
    </button>
  );
}

/** Somebody, or something that happened, with its dates. */
export const EntityRow = ({ e, note, end }: { e: Entity; note?: string; end?: string }) =>
  <Line e={e} name={e.name} note={note} end={end ?? spanText(e)} onClick={() => goTo(e)} />;

export function BaRow({
  when, held, current, isNow,
}: { when: string; held: HeldBy | null; current: string; isNow?: boolean }) {
  // the map ends at the present, so nothing comes after it
  if (!held && when === "After" && store.get().year >= 2024) return null;
  if (!held) {
    return (
      <div className="ba__row ba__row--none">
        <span className="ba__when">{when}</span>
        <span className="ba__none">Nobody on this map</span>
      </div>
    );
  }
  // Repeating the realm's own name either side of "now" answers nothing. Naming a
  // realm only where power actually changed hands makes the change the thing you see.
  const same = !isNow && held.group === current;
  return (
    <button
      className={`ba__row ${isNow ? "is-now" : ""}`}
      onClick={() => !isNow && setYear(held.year)}
      disabled={isNow}
    >
      <span className="ba__when">{when}</span>
      {same ? (
        <span className="ba__same">Same state</span>
      ) : (
        <>
          <span className="ba__swatch" style={{ background: held.color }} />
          <span className={`ba__name ${isNow ? "" : "is-changed"}`}>{held.name}</span>
        </>
      )}
      <span className="ba__year tnum">{formatYear(held.year)}</span>
    </button>
  );
}
