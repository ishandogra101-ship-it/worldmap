# Once Upon Earth

A globe you can turn through 5,000 years of history. (The name is a working one.) Move the timeline from **3000 BCE to 2024** and the map
shows who controlled what in that year, with the people and events recorded for it.

![screenshot](docs/screenshot.png)

## Where the facts come from

- **Borders from 1886:** [CShapes 2.0](https://icr.ethz.ch/data/cshapes/) (CC BY-NC-SA 4.0).
- **Borders before 1886:** [OpenHistoricalMap](https://www.openhistoricalmap.org) where its outline is
  complete and valid, otherwise [Cliopatria](https://github.com/Seshat-Global-History-Databank/cliopatria).
  Rules that compare the sources decide which, in
  [`scripts/pipeline/rules.py`](scripts/pipeline/rules.py). A few old corrections that no source settles are kept and listed in
  [`docs/borders-report.md`](docs/borders-report.md).
- **The Earth itself:** NASA's Blue Marble from above, [Natural Earth](https://www.naturalearthdata.com/) for coasts,
  rivers and lakes. A lake made by a dam shows only once the dam was built. [`CREDITS.md`](CREDITS.md) has every source.
- **Capitals and independence dates since 1816:** checked against the Gleditsch and Ward list of
  independent states.
- **People and events:** [Wikidata](https://www.wikidata.org). A record with no usable date or
  place is left out, with the reason counted in [`docs/report.md`](docs/report.md).
- **Introductions in the panels:** Wikipedia, loaded live and linked.

The rule is to leave a blank rather than guess. `npm run build` fails if the map disagrees with
any place in [`facts/known-borders.json`](facts/known-borders.json).

Before you change any data, read [`docs/HANDOFF.md`](docs/HANDOFF.md).

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # checks the facts, then builds to dist/
```

## Update the data

```bash
npm run borders          # rebuild every border from the sources
npm run facts:publish    # decide which people and events may be shown
npm run facts:check      # fail on anything false
```

People and events are read from Wikidata by the "Find people and events" Action. It takes several
hours, saves as it goes, and does not deploy. `docs/HANDOFF.md` says how to use what it brings back.

## Licence and credits

Code under **GPLv3** (`LICENSE`). Border data is CC BY 4.0. Full attribution is in
[`CREDITS.md`](CREDITS.md).
