import { store, useAtlas } from "../app/store";
import { useHold } from "../app/focus";
import { Icon } from "../design/icons";
import Coverage from "./Coverage";
import { AGES } from "../look/ages";

export default function About() {
  const open = useAtlas((s) => s.aboutOpen);
  return open ? <Window /> : null;
}

function Window() {
  const box = useHold();
  const close = () => store.set({ aboutOpen: false });

  return (
    <div className="modal-scrim" onPointerDown={close}>
      <div
        className="modal"
        ref={box}
        tabIndex={-1}
        aria-modal="true"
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
            Dates, places and reigns come from <A href="https://www.wikidata.org">Wikidata</A> (CC0). If a
            date is missing there, the person is left out. We do not estimate it. The short introductions are
            from Wikipedia (CC BY-SA 4.0) and link to the full article. Portraits are from Wikimedia Commons.
            We show none of Muhammad or his family.
          </p>
          <p>
            A ruler stands at the capital used in the middle of the reign, and only if the border map has the
            same state there. Someone who held several thrones at once is shown at one of them. Everyone else
            stands at their birthplace, or where they died if the source gives no birthplace that can be put on the map. People who never
            ruled need a Wikipedia article in at least five languages.
          </p>
          <p>
            Better-known people appear first when you are zoomed out. That is measured by how many languages
            have a Wikipedia article about them, which favours Europe and the recent past.
          </p>
        </Section>

        <Section title="Peoples">
          <p>
            Where no state is drawn, the map shows peoples and cultures from{" "}
            <A href="https://github.com/aourednik/historical-basemaps">historical-basemaps</A> by Andr&eacute;{" "}
            Ourednik (GPL-3.0). Names in italics are not states. The outlines are rough, so their edges are
            faded. The source has a map for certain years only. We show each people from its map until the
            next one, and never for more than 110 years.
          </p>
          <p>
            Its 1492 map lists over 1,000 homelands in the Americas and elsewhere with no dates. We show them
            from 1492 and not before. Some of these peoples formed later or lived somewhere else at that
            time, and the panel says so.
          </p>
          <p>
            A brown area such as &ldquo;Siberians&rdquo; is a way of life or a wide group, not one nation.
          </p>
        </Section>

        <Section title="Dated sites and cities">
          <p>
            Each small yellow dot is a place where something was dated by radiocarbon, from{" "}
            <A href="https://github.com/people3k/p3k14c">p3k14c</A> (CC0). We turned the raw ages into years
            with the <A href="https://doi.org/10.1017/RDC.2020.41">IntCal20</A> and{" "}
            <A href="https://doi.org/10.1017/RDC.2020.59">SHCal20</A> curves. A blurred dot is a place the
            source hides on purpose to protect it.
          </p>
          <p>
            Cities and their populations come from{" "}
            <A href="https://doi.org/10.1038/sdata.2016.34">Reba, Reitsma and Seto</A> (CC BY 4.0), who put
            two older lists, by Chandler and by Modelski, on a map. The two often disagree, and the panel
            shows both numbers. The map uses each city&rsquo;s present name, such as Istanbul, because the
            source gives older names without saying when they were used. The panel lists them.
          </p>
        </Section>

        <Section title="Blank areas">
          <p>
            Click any blank land and the panel says why. Either no source covers it that year, or our sources
            have no sign that anyone had reached it yet. Blank does not mean empty.
          </p>
        </Section>

        <Section title="What is covered">
          <Coverage />
        </Section>

        <Section title="Also used">
          <p>
            Coastlines, hills, sea floor and rivers from <A href="https://www.naturalearthdata.com/">Natural Earth</A> (public
            domain). Rivers and lakes are drawn where they run today.
            Present-day towns in the search are from <A href="https://www.geonames.org">GeoNames</A> (CC BY 4.0).
            Map drawing by <A href="https://maplibre.org/">MapLibre GL</A>.
          </p>
        </Section>

        <Section title="The skies">
          <p>The sky behind the globe changes with the age. Each one is the night as people of that time painted it, or a photograph of it for our own.</p>
          {AGES.map((a) => <p key={a.id}>{a.name}: <A href={a.sky.link}>{a.sky.what}</A>. {a.sky.by}.</p>)}
        </Section>

        <Section title="Stories and sounds">
          <p>
            Every stop in a story links to the Wikipedia articles its facts come from, and every picture says who made it.
            The sounds are real recordings of today, by Joseph Sardin (<A href="https://bigsoundbank.com">BigSoundBank</A>, CC0).
            Town names in &ldquo;What was here?&rdquo; come from <A href="https://www.geonames.org">GeoNames</A> (CC BY 4.0).
          </p>
          <p>
            Your favourites, your rounds of Same Sky, your birth year and the countries you have opened are kept in this browser only. Nobody else sees them.
          </p>
        </Section>

        <Section title="Same Sky">
          <p>
            Every day has one round, the same for everybody. The 365 pairs were chosen by a script with fixed rules. Both people
            must be widely known, with a portrait, a birthplace and exact dates of birth and death in Wikidata, and the
            Wikipedia article must give the same years. They come from different parts of the world and did different things,
            or their lives met only briefly. Everybody shared at least five years. Nobody comes back within six months.
          </p>
          <p>
            Some people are left out on purpose: anyone known mainly for mass killing, anyone whose dates are in doubt, and
            Muhammad and his family. How often each article is read, from Wikimedia, tells us who is widely known.
          </p>
          <p>
            Old dates follow the calendar of their time. No line in the game changes if the other calendar is used.
            The large portraits are from Wikimedia Commons, each credited on its own screen and in the list below.
          </p>
        </Section>

        <Section title="Keyboard">
          <ul className="modal__keys">
            <li><kbd>&larr;</kbd><kbd>&rarr;</kbd> go to the next change on the map</li>
            <li><kbd>Alt</kbd> + <kbd>&larr;</kbd><kbd>&rarr;</kbd> move one year</li>
            <li><kbd>Shift</kbd> + <kbd>&larr;</kbd><kbd>&rarr;</kbd> jump further</li>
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
