import { store, useAtlas } from "../app/store";
import { Icon } from "../design/icons";
import Coverage from "./Coverage";

export default function About() {
  const open = useAtlas((s) => s.aboutOpen);
  if (!open) return null;
  const close = () => store.set({ aboutOpen: false });

  return (
    <div className="modal-scrim" onPointerDown={close}>
      <div
        className="modal"
        role="dialog"
        aria-label="About this atlas"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button className="modal__close" onClick={close} aria-label="Close">
          <Icon name="close" size={16} />
        </button>

        <div className="eyebrow">About this atlas</div>
        <h2 className="modal__title">Where all this comes from</h2>

        <Section title="Borders">
          <p>
            From 1886 to 2019, borders come from <A href="https://icr.ethz.ch/data/cshapes/">CShapes 2.0</A>{" "}
            (ETH Zurich, CC BY-NC-SA 4.0). After 2019 we keep its last map. Before 1886 they come from{" "}
            <A href="https://www.openhistoricalmap.org">OpenHistoricalMap</A> (public domain) where it has a
            complete outline, and otherwise from{" "}
            <A href="https://doi.org/10.1038/s41597-025-04516-9">Cliopatria</A>, made by the Seshat Global
            History Databank (CC BY 4.0). Each state&rsquo;s panel says which one was used.
          </p>
          <p>
            A sharp line is a border the source documents. A faded edge is approximate: the source knows
            roughly where it ran, often to within 25 km or so. All borders before 1500 are shown faded.
          </p>
          <p>
            Before 1886, Cliopatria looks at the world every few years, so a border may move a few years
            early or late. Start and end dates are compared with Wikidata, and moved when the two are ten
            years apart or less.
          </p>
          <p>
            Borders show who controlled a place, not who had a right to it. Where that is disputed today,
            the panel says so.
          </p>
        </Section>

        <Section title="People and events">
          <p>
            Dates, places and reigns come from <A href="https://www.wikidata.org">Wikidata</A>. If a date is
            missing there, the person is left out. We do not estimate it. The short introductions are from
            Wikipedia (CC BY-SA 4.0) and link to the full article. Portraits are from Wikimedia Commons.
          </p>
          <p>
            Better-known people appear first when you are zoomed out. That is measured by how many languages
            have a Wikipedia article about them, which favours Europe and the recent past.
          </p>
        </Section>

        <Section title="Blank areas">
          <p>
            Blank means the source records no state there. People lived in nearly all of these places. Some
            real states are missing too, including the Ahom kingdom, Benin and Kanem-Bornu.
          </p>
        </Section>

        <Section title="What is covered">
          <Coverage />
        </Section>

        <Section title="Also used">
          <p>
            Coastlines from <A href="https://www.naturalearthdata.com/">Natural Earth</A>, 1:10m (public domain).
            Map drawing by <A href="https://maplibre.org/">MapLibre GL</A>.
          </p>
        </Section>

        <Section title="Keyboard">
          <ul className="modal__keys">
            <li><kbd>&larr;</kbd><kbd>&rarr;</kbd> step through time</li>
            <li><kbd>Shift</kbd> + <kbd>&larr;</kbd><kbd>&rarr;</kbd> larger step</li>
            <li><kbd>Space</kbd> play or pause</li>
            <li><kbd>C</kbd> split the map across two years</li>
            <li><kbd>/</kbd> or <kbd>&#8984;K</kbd> search</li>
            <li><kbd>Esc</kbd> close</li>
          </ul>
        </Section>
      </div>
    </div>
  );
}

function A({ href, children }: { href: string; children: React.ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="modal__section">
      <h3 className="modal__h3">{title}</h3>
      {children}
    </section>
  );
}
