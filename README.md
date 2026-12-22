# Atlas of Power

An interactive map of human history. Move the timeline from **3000 BCE to 2024** and the map
shows who controlled what in that year, with the people and events recorded for it.

![screenshot](docs/screenshot.png)

## Where the facts come from

- **Borders:** [Cliopatria](https://github.com/Seshat-Global-History-Databank/cliopatria), a
  dated set of political borders from the Seshat Global History Databank. Where it is wrong we
  correct it, and list every correction with its reason in
  [`facts/border-fixes.json`](facts/border-fixes.json).
- **Capitals and independence dates since 1816:** checked against the Gleditsch and Ward list of
  independent states.
- **People and events:** [Wikidata](https://www.wikidata.org). A record with no usable date or
  place is left out.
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
npm run facts:borders    # rebuild the borders
npm run facts:import     # read Wikidata
npm run facts:publish    # decide what may be shown
npm run facts:check      # fail on anything false
```

The import can also be run from the Actions tab ("Import people and events"). It commits to the
branch you start it on and does not deploy.

## Licence and credits

Code under **GPLv3** (`LICENSE`). Border data is CC BY 4.0. Full attribution is in
[`CREDITS.md`](CREDITS.md).
