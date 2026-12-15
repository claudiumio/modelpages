# ModelPages

The directory of open-weight AI models and the subscription plans that serve them.
Live at [modelpages.aeglelabs.dev](https://modelpages.aeglelabs.dev), published by
[Aegle Labs](https://aeglelabs.dev).

One static Astro site, rendered from a versioned catalog. No runtime fetch and no
database: every page is built from `data/catalog.json`.

## Routes

| Route | What it is |
| --- | --- |
| `/` | the directory: search, quick tabs, filter rail, lab thumb index |
| `/models/<lab>/<slug>/` | one model: specs, modality matrix, every subscription that serves it |
| `/plans/<id>/` | one verified plan: tiers as printed, vendor terms, privacy clauses, models served |
| `/sources/` | every plan tracked, where it was read, in what state |
| `/about/` | what the site prints and what it leaves out |

Filter state lives in the URL (`/?lab=Zhipu+AI&reads=image&market=intl`), so a
filtered view is linkable.

## Commands

```bash
pnpm dev        # astro dev
pnpm build      # static build into dist/
pnpm validate   # data invariants (scripts/validate.mjs), exits 1 on failure
pnpm typecheck  # astro check
pnpm test       # vitest: catalog derivation and filter semantics
pnpm check      # all five, in that order
```

## Data

`data/catalog.json` is generated. It carries every fact with its source URL and
the day it was read. Do not edit it by hand; change the inputs and regenerate.

```
raw/models.dev.api.json   fetched with curl (not committed, re-downloads in a second)
registry/plans.json       editorial: which subscriptions we track, market, plan type
curated/*.json            verified price, quota and privacy facts with verbatim snippets
        │
        ▼  node scripts/extract.mjs
data/catalog.json         the published catalog
        │
        ▼  node scripts/validate.mjs        (CI gate)
src/lib/catalog.ts        derives directory entries, offers per model, facets
```

`scripts/extract.mjs` needs the raw models.dev dump:

```bash
mkdir -p raw && curl -sSL https://models.dev/api.json -o raw/models.dev.api.json
node scripts/extract.mjs
```

The validator refuses a price, quota or privacy claim that is not `not_declared`
and lacks a value, a verbatim snippet, an https URL and a date; it refuses a
`not_declared` claim that carries a value or a snippet; it refuses a closed model
with no plan serving it; it refuses an `as_published` string that does not print the
recorded amount; and it compares the plan links that resolve to no model against
`data/join-baseline.json`, so a broken join is a reviewed diff instead of a warning.

## Editing rules

- Prices are printed as the vendor's string (`as_published`). Nothing converts,
  sums, averages or turns them into a cost per token. `src/lib/format.ts` formats
  counts and context windows only.
- A vendor that says nothing about training is `not_declared`. That is not a `no`,
  and the UI must never render it as one. Training and retention are separate axes.
- Model specs come from models.dev, single-sourced and dated; the join from plan to
  model is repaired in `scripts/extract.mjs` and leftovers land in
  `data/join-report.json`.
- `data/coverage.json` records what is deliberately outside the catalog
  (closed-weight models that no tracked plan serves).

## Visual system

A printed directory, not a dashboard: yellow stock `#FFC800`, ink `#16150F`, white
sheets only for offers, one hard shadow under the search field, and rules instead of
cards. Tokens live in `src/styles/tokens.css`; the directory and the model/plan
sheets in `app.css` and `model.css`. Type is Archivo, Instrument Sans and JetBrains
Mono, self-hosted through `@fontsource-variable`. Modality icons are Heroicons
(`@heroicons/react`, MIT licence), 24/solid: DocumentText, Photo, SpeakerWave and Film.

The directory list is a React island (`src/components/Directory.tsx`) so filtering is
instant; every other page is server-rendered Astro. On the first paint the island
shows the full directory, then applies any filters in the URL once it hydrates.

## Layout

```
data/            generated catalog and its audits
schema/          TypeScript contract (model.ts) and JSON Schema for the catalog
scripts/         extract.mjs (generate) and validate.mjs (CI gate)
registry/ curated/   the editorial inputs
src/lib/         catalog derivation, filter semantics, formatting (pure, tested)
src/pages/       index, models/[...slug], plans/[slug], sources, about
src/components/  Directory (React island), ListingRow, OfferSheet, PrivacyRow, chrome
src/styles/      tokens, app, model
```
