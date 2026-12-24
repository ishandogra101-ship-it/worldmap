# Read this before changing any data

Atlas of Power, live at https://ishandogra101-ship-it.github.io/worldmap/,
deployed from `main`.

## The one rule

**Leave it blank rather than guess.**

If a date, place, ruler or border is not in a source, it does not go on the map.
Never fill a gap, estimate an end date, carry a border into a year the source
does not cover, or write a fact from memory.

The first version did the opposite. A test failed whenever a known state was
missing from any year, so the only way to pass was to invent one. Missing death
dates became "birth + 72", missing reign ends "start + 25", and 116 territories
were drawn by hand from recall. That test is gone. Do not bring it back.

## Where facts come from

| What | Source | File |
|---|---|---|
| Borders from 1886 | CShapes 2.0 | `scripts/pipeline/` |
| Borders before 1886 | OpenHistoricalMap where complete and valid, else Cliopatria (pinned commit) | `scripts/pipeline/rules.py` decides |
| Coasts | Natural Earth 1:10m, painted over the states | `scripts/pipeline/coast.py` |
| Peoples | historical-basemaps, names checked against Wikipedia and Wikidata | `scripts/pipeline/peoples.py` decides |
| Dated sites | p3k14c, calibrated with IntCal20 or SHCal20 | `scripts/pipeline/sites.py` |
| Cities | Reba, Reitsma and Seto | `scripts/pipeline/cities.py` |
| "No one known to live here yet" | the first record of people on each remote island | `scripts/pipeline/arrivals.py` |
| Capitals and independence dates since 1816 | Gleditsch and Ward | `facts/gleditsch-ward.json` |
| People and events | Wikidata, found by kind of thing and never by name | `scripts/wikidata/find.mjs`, `read.mjs` |
| What is allowed on screen | the only thing that writes people and events | `scripts/wikidata/publish.py` |
| Places we are sure of | the build fails if the map disagrees | `facts/known-borders.json` |

`canonical/` and `staging/` are from the first version. `canonical/` was drafted
by an AI from recall. Nothing on the map reads its borders. Do not copy from it.

## Commands

```
npm run facts:check      fails on a false claim, never on a gap. Runs in every build.
npm test                 opens the app in a real browser and tries what it promises
npm run borders          rebuilds every border from the sources (over an hour)
npm run facts:publish    decides which records may be shown, once they are downloaded (below)
```

## The globe

Every year is painted by one layer of our own inside MapLibre, `src/map/globe/layer.ts` (WebGL2).
While time moves it mixes 115 prepared years, which `scripts/app/years.py` bakes from the border
files into `public/data/look/years-*.bin`, and nothing is fetched. Once time rests, `exact.ts` draws
the true year from its own shapes, cut into triangles by a worker. `src/map/sides.ts` decides which
edges are borders. So after any change to the borders or the colours, run in this order:

```
.cache/venv/bin/python scripts/app/colours.py          one colour for each power, apart from its neighbours
.cache/venv/bin/python -I scripts/app/years.py <Natural Earth> public/data/look
node scripts/app/search.mjs <GeoNames>                 names in the search
.cache/venv/bin/python scripts/app/here.py             "What was here?"
.cache/venv/bin/python scripts/app/shifts.py           the call-outs while the years play
npm run facts:publish                                  who ruled what, matched again
```

`scripts/app/look.py` paints the photograph and the paper map for the view from afar, and
`scripts/app/lakes.py` decides which lakes stand in which years, with `facts/water.json` for what
no other source dates. The photograph close in is live from NASA GIBS, the relief from Mapterhorn
and the rivers from OpenFreeMap. When they do not answer, our own pictures stay.

`src/timeline/clock.ts` is the only thing that moves time. The year in the store changes when the
clock has come to rest, and the panels follow the store.

## Who was where

- "In power" comes from `public/data/reigns/`: a ruler is matched with the state that the border map
  draws at their capital in those years. There is no list of names.
- `sure` holds the years in which somebody was certainly alive, whichever way their vague dates fall.
  Nobody is listed as alive outside them.
- `stays` holds dated homes and workplaces from Wikidata, read by `scripts/wikidata/stays.mjs`. Only
  about 2,200 people have any. Everybody else is "born in", which does not say that they were there.
- A portrait without a clear face is not shown. `scripts/app/faces.py` looks for the face.
- `scripts/pipeline/names.py` mends state names that are no names ("history of Ecuador") by rule.
  `facts/rival-governments.json` holds the two entries that stood for the wrong government.
- `scripts/pipeline/cities.py` leaves out listings that cannot be right and writes them down in
  `facts/cities-left-out.json`.

To fix a wrong border: add the place and year to `facts/known-borders.json`, see
the check fail, then change a rule in `scripts/pipeline/rules.py` that compares
sources. Never add a list of hand corrections.

People and events are read by the `Find people and events` Action, which takes
several hours because Wikimedia allows three requests at once. It saves as it
goes, and a new run carries on. Download its `read-*` and `linked` artifacts into
`.cache/wikidata/read/` and its `found-*` ones into `.cache/wikidata/found/`,
then run `publish.py`. A ruler is shown at the capital of the middle of the
reign, and only when the border map has that state there. `facts/people-report.json`
counts every refusal, and `docs/report.md` puts it in plain words.

`scripts/wikidata/prove.mjs` compares 100 random records with Wikipedia, and with
`rulers` after the seed, 50 reigns and 50 events. Read the ones it marks "to read"
and write what you found in `facts/sample-read.json`. Then run `scripts/pipeline/prove.py`.
Use a new seed after every new import, and choose it before looking.

Peoples need their names looked up first. The `Look up peoples` Action does that
and commits `facts/peoples/` whenever `peoples_names.py` changes. Then run
`peoples.py`, `arrivals.py` and `peoples_report.py`, about two minutes in all.
`docs/peoples-report.md` has the coverage by year and every refusal reason.

## Known weak spots

- The 1492 homelands have no dates in the source. Groups that Wikipedia's
  categories show to be of African or mixed descent are refused, but others that
  formed or moved after 1492 still show (Seminole, Brothertown). Their panels say so.
- About 800 names on the peoples maps match nothing in Wikipedia or Wikidata.
  Some are states under an odd spelling. Their panels say the name is not checked.
- p3k14c has no samples for New Zealand, Madagascar, Indonesia or most of the
  Pacific. First arrivals there rest on the peoples maps alone, so they are rough.

- Before 1886 Cliopatria samples every few years. Start and end dates are moved
  to Wikidata's when the two are ten years apart or less; larger gaps are only
  reported.
- OpenHistoricalMap often draws what an empire claimed. After 1500 such a shape
  is trimmed to what Cliopatria records as held, or left out.
- CShapes ends in 2019, so 2020 to 2024 repeat its last map.
- Some colonies after 1886 carry CShapes's modern name (Ghana, Mali, Benin).
- 24 entries of the old hand list `facts/border-fixes.json` are still applied, the
  ones marked `"keep": true`, because no source settles them. `old_fixes.py` tests
  the rest; `docs/borders-report.md` lists every entry the rules do not cover.
- A ruler needs a capital the map agrees with, so rulers of states too small to be
  drawn are not at their capitals: modern popes in the Vatican, the princes of Monaco.
  They still show at their birthplaces. Gibraltar is drawn as part of Spain.
- Nobody is shown without a recorded birth and death date and a town. That leaves out
  Khufu, Attila, Sargon of Akkad, Spartacus and Laozi. `docs/report.md` lists the reasons.
- Western Australia is blank in the mid 1800s, though Britain claimed it.
- Borders show control, not claims. `src/data/disputed.ts` adds the sentence
  shown for places in dispute today.
