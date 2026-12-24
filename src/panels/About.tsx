import { store, useAtlas } from "../app/store";
import { useHold } from "../app/focus";
import { Icon } from "../design/icons";
import Coverage from "./Coverage";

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
            A thin line is a border the source documents. Where two colours melt into each other the border is
            approximate: the source knows roughly where it ran, often to within 25 km or so. It stays soft
            however close you come. All borders before 1500 are shown this way.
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
            stands where Wikidata says they lived or worked in that year. For most people it does not say, and then they stand at
            their birthplace with the words &ldquo;born here&rdquo;, or where they died if no birthplace can be put on the map. That does not mean
            they were there. Someone known only to a decade or a century is shown only in years when they must have been alive. People who never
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
            Ourednik (GPL-3.0). Their names are written lighter than those of states. The outlines are rough, so their edges are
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
            source gives older names without saying when they were used. The panel lists them. We leave out 36 listings that
            cannot be right, such as 13 million people in Montevideo in 2000.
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

        <Section title="Land, sea and rivers">
          <p>
            The satellite photograph is <A href="https://visibleearth.nasa.gov/collection/1484/blue-marble">Blue Marble</A> by NASA (public domain),
            with relief and sea floor. It was put together from pictures of 2004. When you come closer, more of it loads
            from <A href="https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api">NASA GIBS</A>. The Atlas look is
            drawn by us, with heights from the <A href="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</A>, which
            join <A href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">many national sources</A> and, at sea, ETOPO1 by NOAA.
          </p>
          <p>
            The shadows of the mountains close in are from measured heights by <A href="https://mapterhorn.com/attribution/">Mapterhorn</A>, which
            joins many open sources. Its largest is the Copernicus DEM (&copy; DLR e.V. 2010-2014 and &copy; Airbus Defence and Space
            GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved). Its page names every other one.
          </p>
          <p>
            Close in, the rivers are from <A href="https://www.openstreetmap.org/copyright">OpenStreetMap</A> (&copy; OpenStreetMap
            contributors, ODbL), through <A href="https://openfreemap.org">OpenFreeMap</A>{" "}
            and <A href="https://www.openmaptiles.org/">OpenMapTiles</A>. We leave out canals. From afar the rivers, and
            always the coast and the lakes, are from <A href="https://www.naturalearthdata.com/">Natural Earth</A> (public domain).
          </p>
          <p>
            A lake made by a dam shows only from the year of the dam, by Natural Earth and Wikidata. A dam lake with no year in
            either shows from 2004, when the photograph has it. The Aral Sea keeps its shape of the 1950s until 1987, because we have no outline
            for the years between. The Dutch polders are sea until each was drained. Coasts and rivers are as they are today. Many ran
            elsewhere in the past, and we have no source that says where for every year. The photograph shows farms and cities of today too.
          </p>
          <p>
            Present-day towns in the search are from <A href="https://www.geonames.org">GeoNames</A> (CC BY 4.0).
            Map drawing by <A href="https://maplibre.org/">MapLibre GL</A>.
            Letters: <A href="https://github.com/vercel/geist-font">Geist</A> and, for the seas, <A href="https://github.com/productiontype/Newsreader">Newsreader</A> (both SIL Open Font License).
          </p>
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
            <li><kbd>/</kbd> or <kbd>Ctrl</kbd> <kbd>K</kbd> search</li>
            <li><kbd>&larr;</kbd><kbd>&rarr;</kbd> one year back or on</li>
            <li><kbd>Page Up</kbd><kbd>Page Down</kbd> a hundred years on or back</li>
            <li><kbd>Enter</kbd> on the large year: type a year</li>
            <li><kbd>Shift</kbd> with <kbd>&larr;</kbd><kbd>&uarr;</kbd><kbd>&rarr;</kbd><kbd>&darr;</kbd> turn the globe</li>
            <li><kbd>+</kbd><kbd>-</kbd> come closer, go back</li>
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
