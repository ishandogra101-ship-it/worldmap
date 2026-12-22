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
| Borders | Cliopatria (Seshat), pinned commit | `scripts/facts/build-borders.mjs` |
| Corrections to borders | one entry each, with a reason | `facts/border-fixes.json` |
| Capitals and independence dates since 1816 | Gleditsch and Ward | `facts/gleditsch-ward.json` |
| People and events | Wikidata, by statement rank and date precision | `scripts/facts/import.mjs` |
| What is allowed on screen | the only thing that writes people.json and events.json | `scripts/facts/publish.mjs` |
| Places we are sure of | the build fails if the map disagrees | `facts/known-borders.json` |

`canonical/` and `staging/` are from the first version. `canonical/` was drafted
by an AI from recall. Nothing on the map reads its borders. Do not copy from it.

## Commands

```
npm run facts:check      fails on a false claim, never on a gap. Runs in every build.
npm run facts:borders    rebuilds the borders (downloads about 40 MB)
npm run facts:import     reads Wikidata (GitHub Actions can reach it; some sandboxes cannot)
npm run facts:publish    decides which imported records may be shown
```

To fix a wrong border: add the place and year to `facts/known-borders.json`, see
the check fail, add a correction with its reason to `facts/border-fixes.json`,
rebuild, see it pass.

## Known weak spots

- Before 1816 the border source samples every few years. Famous dates have been
  corrected. Others can be a few years out.
- Raids and sieges are sometimes drawn as if the attacker held the land. Vienna
  in 1529 and 1683 is corrected; smaller cases remain.
- Prussia from 1815 to 1867 is inside "German Confederation".
- Missing states: Ahom, Benin, Kanem-Bornu before 1385, the Swahili cities.
- Western Australia is blank in the mid 1800s, though Britain claimed it.
- Borders show control, not claims. `src/data/disputed.ts` adds the sentence
  shown for places in dispute today.
