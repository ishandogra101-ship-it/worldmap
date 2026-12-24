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
npm run borders          rebuilds every border from the sources (over an hour)
npm run facts:publish    decides which records may be shown, once they are downloaded (below)
```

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

`scripts/wikidata/prove.mjs` compares 100 random records with Wikipedia. Read
the ones it marks "to read" and write what you found in `facts/sample-read.json`.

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
- On branch `pipeline`, `npm run build` stops at `facts:check` with 27 failures.
  In 11 the map is right and the check expects another name, or a point just
  outside the city. One is a real disagreement between sources (Delhi, 1800).
  The other 15 are source errors no rule here catches: Paris 1942, West Berlin,
  Canada 1868, Babylon 330 BC (blank), Jerusalem 1245, Beijing 1279 and 1280,
  Kaifeng 1128, Hangzhou 1130, Prague 1550, Constantinople 1920, Samarkand 1490,
  Ghana 1930 (today's name) and Sierra Leone 1880.
- Some colonies after 1886 carry CShapes's modern name (Ghana, Mali, Benin).
- `facts/border-fixes.json` is no longer applied. `old_fixes.py` only uses it as
  a test; `docs/borders-report.md` lists every entry the rules do not cover.
- Western Australia is blank in the mid 1800s, though Britain claimed it.
- Borders show control, not claims. `src/data/disputed.ts` adds the sentence
  shown for places in dispute today.
