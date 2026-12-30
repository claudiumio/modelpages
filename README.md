# ModelPages

The directory of open-weight AI models and the subscription plans that serve them.
Live at [modelpages.aeglelabs.dev](https://modelpages.aeglelabs.dev), published by
[Aegle Labs](https://aeglelabs.dev).

One Astro app on Cloudflare Workers, rendered from a versioned catalog: every
page is built from `data/catalog.json` or, on the live site, from the newest
snapshot in D1. Nothing is fetched from a supplier page while a visitor waits.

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
bun install        # install dependencies from bun.lock
bun run dev        # astro dev on the Cloudflare runtime (local D1)
bun run build      # Worker + assets build
bun run deploy     # requires MODELPAGES_D1_ID (see docs/refresh.md)
bun run validate   # data invariants (scripts/validate.mjs), exits 1 on failure
bun run typecheck  # cf workers types && astro check
bun run test       # vitest under Bun: catalog derivation, filters, the refresh pipeline
bun run check      # validate, typecheck, lint, test, build, check:lang
```

The toolchain runs on Bun. `bun run` executes each package binary on the runtime
the binary declares, so `astro` and `cf` run on Node (their bins declare
`#!/usr/bin/env node`) for `bun run dev`, `bun run build`, `bun run preview`,
`bun run typecheck` and `bun run deploy`. Those commands load
`cloudflare.config.ts`, which `@cloudflare/config` refuses to load on Bun
(`cloudflare.config.ts loading is not supported on Bun. Please use Node.js v22.18.0
or higher.`) because it uses `module.registerHooks`, which requires Node >= 22.18
(`engines.node` in `package.json`). That is why `bun --bun run build` and `bun --bun run typecheck` fail
by design: use `bun run build` and `bun run typecheck` (without `--bun`). The
scripts, lint, validation and CI use Bun; `bun run test` runs Vitest on Bun via
`bun --bun vitest run`.

The six-hour collector, the D1 snapshot and the deploy steps are documented in
[docs/refresh.md](docs/refresh.md). The schedule calls the Worker on its
`modelpages.example.workers.dev` host rather than on the site domain,
because the site's zone runs Bot Fight Mode and answers the GitHub runner with a
`Just a moment...` challenge; that host serves only `/api/`.

## Data

`data/catalog.json` is the bundled edition: every fact with its source URL and the
day it was read. Do not edit it by hand; change the inputs and regenerate. In
production the site reads a fresher catalog from a D1 snapshot that a GitHub
Actions schedule rebuilds every six hours — see [docs/refresh.md](docs/refresh.md).

```
raw/models.dev.api.json   fetched with curl (not committed, re-downloads in a second)
registry/plans.json       editorial: which subscriptions we track, market, plan type
registry/weights.json     weights flags read off the lab's page, over models.dev
registry/names.json       model names read off the lab's page, over models.dev
curated/*.json            verified price, quota and privacy facts with verbatim snippets
        │
        ▼  bun scripts/extract.mjs
data/catalog.json         the published catalog
        │
        ▼  bun scripts/validate.mjs        (CI gate)
src/lib/catalog.ts        derives directory entries, offers per model, facets
```

`scripts/extract.mjs` still produces that bundled edition; `worker/refresh/catalog.ts`
is the same pipeline ported to the Worker, and a test rebuilds the catalog through
both from a committed models.dev subset and fails if catalog, coverage or join
report drift apart.

`scripts/extract.mjs` needs the raw models.dev dump:

```bash
mkdir -p raw && curl -sSL https://models.dev/api.json -o raw/models.dev.api.json
bun scripts/extract.mjs
```

A change that only touches `curated/` (a translation, a re-read plan) rebuilds the
plans and leaves the model facts and the plan-to-model joins alone, so an edit here does
not pull whatever the upstream dump changed in the meantime:

```bash
bun scripts/extract.mjs --keep-models data/catalog.json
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
- Everything the site prints is English, including strings from a Chinese vendor
  page: the English text goes in the field the page renders, and the vendor's own
  wording goes in the `*_original` field beside it, which nothing renders. A plan
  read on a Chinese page carries `source_language: "zh"`, and the validator then
  demands the vendor's string for the operator, terms, privacy clause, tier names,
  prices, allowances and allowance notes, and checks that a price original prints
  the same figures as its translation. `bun run check:lang` reads every built file —
  pages, the JavaScript chunks the directory island runs on, and CSS — and fails on
  any that still carries Chinese. The island imports `src/lib/entry.ts`, never
  `src/lib/catalog.ts`, so the catalog and the vendor's originals stay server-side.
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
Mono, self-hosted as glyph subsets of the `@fontsource-variable` files (see
`scripts/subset-fonts.sh`). Modality icons are Heroicons
(`@heroicons/react`, MIT licence), 24/solid: DocumentText, Photo, SpeakerWave and Film.

The directory list is a React island (`src/components/Directory.tsx`) so filtering is
instant; every other page is server-rendered Astro. On the first paint the island
shows the first 40 listings in the default order; search, filters and sorting need
JavaScript, and a `<noscript>` note says so. Once it hydrates it applies any filters
in the URL.

## Layout

```
data/            generated catalog and its audits
schema/          TypeScript contract (model.ts) and JSON Schema for the catalog
scripts/         extract.mjs (generate), validate.mjs and check-rendered-language.mjs (CI gates)
registry/ curated/   the editorial inputs
src/lib/         catalog derivation, filter semantics, formatting (pure, tested)
src/pages/       index, models/[...slug], plans/[slug], sources, about
src/components/  Directory (React island), ListingRow, OfferSheet, PrivacyRow, chrome
src/styles/      tokens, app, model
```

## License

MIT, see [LICENSE](LICENSE): the code, and the data in this repository (the
catalog, the curated plans, the registry) under the same license. Supplier
snippets and quotes stay attributed to their source with URL and date of
reading, as [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) explains. Issues and
pull requests are welcome.
