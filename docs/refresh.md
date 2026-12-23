# How the catalog stays current

ModelPages publishes what the vendors print. The site reads the current catalog
from a D1 snapshot, and a GitHub Actions schedule rebuilds that snapshot every
six hours: models.dev for specs and the plan-to-model join, the vendors'
own pages for price strings, quotas and privacy clauses. An update needs no
rebuild, no pull request and no approval; a code change still does.

```mermaid
flowchart LR
  cron["GitHub Actions<br/>23 */6 * * *"] --> collect["collect"]
  collect --> md["models.dev/api.json"]
  collect --> pages["vendor page per verified plan<br/>fetch → Browser Rendering → Firecrawl"]
  md --> build["buildCatalog (extract.mjs, ported)"]
  pages --> build
  build --> validate{"validate + completeness"}
  validate -- ok --> publish["INSERT snapshots (published)"]
  validate -- "invalid / truncated" --> reject["INSERT snapshots (rejected)<br/>reason recorded"]
  publish --> site["Astro SSR reads newest published row"]
  reject --> site
  site --> ui["/ · /models/… · /plans/… · /sources/ · /api/status.json"]
```

## What is automatic, what is not

| Change | Handled by the schedule | Needs a human |
| --- | --- | --- |
| Model added, removed or changed in models.dev | yes — new models get pages on the next pass | — |
| Plan-to-model join changed | yes — recorded in the snapshot and shown on /sources | a look when a served model disappears |
| Price string still on the vendor page | yes — confirmed every six hours | — |
| Price changed, page redesigned, page down | no — the last verified record stays and the plan is flagged | re-read the page and edit `curated/` |
| Quotas and privacy clauses | re-read from the page, reported per run | edited by hand in `curated/` |
| A new subscription appears on models.dev | no — `registry/plans.json` is editorial | add the plan there, then curate it |

`scripts/extract.mjs --verified-at YYYY-MM-DD` sets the day the bundled edition
claims to have read (default: the day it runs), and the parity test passes the
same date to both builders so a divergence in the dates fails instead of being
masked.

Curated facts live in `curated/*.json`, which is compiled into the Worker and the page readers; a curation change ships with the next deploy, not with the next scheduled run.

The collector never invents a number. It re-reads the page each verified plan
cites and checks that the recorded `as_published` strings are still printed
there. When they are not, the catalog keeps the last verified record, the run is
flagged with the page, the HTTP status or the strings that went missing, and the
observed dollar amounts on the page are listed on `/sources` so a human can
re-curate with the real numbers. Nothing is rewritten in silence.

## Publication rules

- A run builds a complete catalog, validates it with the same invariants as
  `scripts/validate.mjs` **and** the same JSON schema, and only then inserts a row in
  `snapshots`. One insert is the publication; readers take the newest `published`
  row. The schema check runs the generated standalone validator
  (`worker/refresh/catalog-schema.generated.ts`) because the Workers runtime refuses
  the `new Function` Ajv compiles with; `bun run validate` fails when that file does not
  match `schema/catalog.schema.json`, so the runtime can never fall behind the gate.
- The insert carries its own dedupe guard (`INSERT ... WHERE NOT EXISTS` on the
  published checksum) because D1 serialises writes. A catalog that already exists in
  retained history is still publishable: an upstream A→B→A flip, or a revert, writes
  a new row with the catalog's own dates untouched instead of failing. This used to
  be a unique index and it broke exactly that case.
- A catalog identical to the current one does not create a new row: the row's
  `checked_at` and `meta` are refreshed instead, so a quiet run writes one row. A
  revert that lands on the catalog already live records its `republished_at` there,
  so `/sources` dates the republication instead of printing it without a day.
- Published rows are kept for 40 publications (about ten days at four runs a day)
  and rejected rows are pruned separately, so a long outage cannot push the rollback
  target out of the window.
- `POST /api/refresh?revert=1` (same token) is the rollback path. It republishes the
  **second** newest `published` row by id — never a `rejected` one — as the newest
  publication, and it returns `{ "status": "nothing" }` with a 200 and no write when
  only one publication exists. Two reverts in a row therefore alternate between the
  two most recent catalogs instead of walking further back. The republication keeps
  the original `generated_at` and `checked_at` and records `republished_from` in the
  snapshot metadata, so `/sources` says "Republished on X, originally published Y"
  instead of claiming a fresh reading of the vendor pages.
- An invalid catalog is stored as `rejected` with the reasons and the payload for
  audit. The last `published` row keeps serving the site.
- A truncated models.dev dump is refused by a completeness guard (models, plans or
  verified plans falling below 90% of the last snapshot), mirroring the mpox panel.
  The guard needs the previous catalog to compare with, so a snapshot read that
  fails is a rejected run — recorded with the reason, the last publication stays
  live — instead of a pass with the guard silently switched off.
- The join-baseline pin from `scripts/validate.mjs` stays a CI gate for the
  repository copy. At runtime it would block new models from entering, so join
  changes are recorded in the snapshot metadata and listed on `/sources` instead.
- Vendor pages that fail to load do not block the publication of the rest of the
  catalog; they are flagged in the snapshot metadata and on `/sources`.
- A price check reports `ok`, `literals_missing`, `fetch_failed`,
  `no_pricing_source` or `not_checked`. `not_checked` is a verified plan whose
  tiers publish no price: there is nothing to prove, so the row says so instead
  of claiming the strings are still printed. Only `literals_missing` and
  `fetch_failed` become warnings; `no_pricing_source` and `not_checked` are
  recorded on `/sources` and stay out of the warning list.
- Besides the price page, each plan's docs page is read for the recorded quota
  strings and its policy page for the quoted privacy paragraph. Both are reported
  per run (`ok`, `partial`, `unreadable`, `fetch_failed`, `not_checked`) and never
  gate publication: quotas and clauses stay curated by hand. `partial` and
  `fetch_failed` become warnings; `unreadable` does not, because a page that
  answers but holds none of the recorded strings is also what a redesigned page
  looks like before a human re-curates it — it stays listed on `/sources`.
- A run that throws records a `rejected` row with the reason before the failure
  surfaces: the GitHub job fails and names the reason, and `POST /api/refresh` answers
  `500` with `{ "status": "error", "errors": [...] }` instead of an empty 500.

## Cost and limits (Cloudflare Free, measured on the mpox account)

| Resource | This project | Free limit |
| --- | --- | --- |
| D1 rows written | 1–2 per run (4 runs/day) | 100,000/day |
| D1 rows read | 1 per page request | 5,000,000/day |
| Browser Rendering | 1–12 page renderings per run (only pages whose HTML is a shell), capped at 12 | 10 minutes/day |
| Worker invocations | 4 scheduled runs/day plus traffic | 100,000/day |
| KV writes | none — the snapshot lives in D1 | 1,000/day |

Browser Rendering is the tightest budget: each run renders only the pages whose
served HTML does not already carry the recorded strings, and the reader refuses to
start more than twelve browsers per run (about 6.5 minutes a day across four runs
at ~8 s each, inside the 10-minute free allowance; raise `MAX_RENDERS_PER_RUN` or
move the plan list to a rotation if the catalogue grows). A `429 Browser time
limit exceeded` is recorded as a failed read and never costs a record: the page
keeps its last verified values and the plan stays flagged on `/sources`.

The read order is about failures too, not only cost: a fetch that throws (WAF
block, TLS, timeout) falls through to the browser, and then to Firecrawl when it
is configured, before the plan is flagged `fetch_failed`. The stored flag keeps
every error message so a 403 is not confused with a redesigned page.

Every read has a deadline and a ceiling, so one slow or oversized page cannot hold
the run: plain fetches give up after 15 s (models.dev and Firecrawl after 30 s), a
page body is capped at 5 MB (models.dev at 50 MB) and is streamed, so the limit is
enforced before the bytes are in memory. Redirects are followed by hand, at most
two, and only inside the site of the URL being read: a curated host that moved a
path or added a trailing slash still resolves, while a page that redirects the
Worker to another site is refused and flagged.

Serving is cheap by design: the isolate keeps the parsed catalog keyed by the
snapshot checksum and memoises the derived view per catalog object, so the hot
path does one D1 row read and no JSON parse. Metadata is parsed per request even
when the catalog comes from that cache, so a fresh vendor-page flag is never
hidden by an identical catalog. `cache-control: public,
max-age=60, s-maxage=300` is sent on HTML, but edge caching only happens if a
Cache Rule for the zone allows it — the isolate cache is what keeps renders
under a few milliseconds.

Firecrawl is the last resort, used only when both fetch and the browser fail and
`FIRECRAWL_API_KEY` is set. One scrape is one credit; the free tier is small and
was nearly exhausted in December 2026, so the default path never touches it.

## Deploying

Code deploys by pull request, as with the rest of the site. Nothing here merges
automatically.

The production D1 database is `modelpages` (WNAM), with
`migrations/0001_snapshots.sql` and `migrations/0002_republish.sql` applied
(2026-12-15). `0002` (drops the published-checksum unique index, adds
`republished_at`) only ever runs through `cf d1 migrations apply`, which keeps its
own applied-migration ledger: the file is not idempotent on its own, since
`ALTER TABLE ... ADD COLUMN` fails the second time, so never replay it by hand
against a database that already has the column. Without it, republishing a
catalog that sits in history would still be refused by the index and the run
would 500.
Export `MODELPAGES_D1_ID` in the deployment shell. Local checks use a placeholder,
not a live database. For automation, pass the repository variable of the same name
into the deployment environment explicitly. The route `modelpages.aeglelabs.dev` is
declared in the same file and is created by the deploy.

```bash
export MODELPAGES_D1_ID="<your-d1-database-id>"
cf auth login                            # or export CLOUDFLARE_API_TOKEN=...
cf deploy --dry-run                      # builds and runs the project checks, deploys nothing
bun run deploy                           # builds and deploys Worker + assets
```

`GET /api/status.json` distinguishes "no snapshot yet" (`source: "bundled"`, no
`error`) from a database problem (`source: "bundled"` with `error` set to
`db_unavailable` or `snapshot_unreadable`); it is the first thing to read after a
deploy. The route is public, so it publishes codes and counts, not the collector's
text: `errors` and `warnings` are how many the last pass recorded, and the
messages themselves stay in the Worker log. A problem the route does not
recognise is reported as `unavailable`, so a new internal reason never reaches
the body unclassified.

Secrets are optional; the collector works without them (fetch plus Browser
Rendering) and only the manual trigger and the Firecrawl fallback need them:

```bash
cf workers secrets update COLLECT_TOKEN --text "$(openssl rand -hex 24)"   # enables POST /api/refresh
cf workers secrets update FIRECRAWL_API_KEY --text "fc-..."               # enables the Firecrawl fallback
```

With wrangler installed instead, the equivalents are
`bunx wrangler secret put COLLECT_TOKEN` and
`bunx wrangler secret put FIRECRAWL_API_KEY`.

The D1 binding, the Browser Rendering binding and the custom domain all come
from `cloudflare.config.ts`; nothing has to be created by hand. The deploy needs
no `--secrets-file`: both secrets already exist on the Worker, and a secret still
holding the deploy's `not-configured` placeholder counts as off (the manual
trigger answers 404, Firecrawl is never called). A real `COLLECT_TOKEN` enables
`POST /api/refresh` and, with the same value in GitHub, the schedule:

```bash
cf workers secrets update COLLECT_TOKEN --text "$(openssl rand -hex 24)"
gh secret set COLLECT_TOKEN --body "<the same value>"        # or the repository Settings → Secrets → Actions
```

## What wakes the collection

The Worker declares **no** cron trigger: the account is on Workers Free, which
allows five cron triggers and the other sites hold the slots. The schedule is
external — `.github/workflows/refresh.yml` runs every six hours (`23 */6 * * *`,
plus `workflow_dispatch`) and does `POST /api/refresh` with
`Authorization: Bearer ${{ secrets.COLLECT_TOKEN }}`, failing the job and naming
the cause when the answer is not 200.

**The request goes to the Worker's `workers.dev` host, not to the site domain.**
`modelpages.aeglelabs.dev` lives in a zone with Bot Fight Mode on, and that edge
answers the GitHub runner with an HTML `Just a moment...` challenge (HTTP 403)
before the Worker is reached, so no token can get through — and the zone's
protection stays on because other sites share it. Set the Actions repository variable `REFRESH_URL` to your Worker endpoint, for example
`https://modelpages.example.workers.dev/api/refresh`, where nothing sits
in front of the Worker. That host is the collection's door only: `worker/index.ts`
answers 404 for every path outside `/api/` there, so the site has no second,
indexable copy. A 403 from the Worker itself is a plain `forbidden`, never HTML:
the workflow names the two cases apart, because the fix for one is "keep the
schedule on the workers.dev host" and for the other "the two tokens differ". A
404 still means the Worker token is missing, still the placeholder, or differs from
the Actions secret.

The endpoint answers 200 with the
outcome in the body, so the job reads it too: `published` and `unchanged` are
successes, and a `rejected` catalog (models.dev down, build error, validation or
completeness refusal) fails the job with the recorded reasons instead of passing
green while the old snapshot stays live. GitHub may delay a scheduled run by
a few minutes, which is why nothing in the site depends on the exact hour. The
`scheduled` handler in `worker/index.ts` stays for the day a cron slot is free;
until then the workflow is the official trigger.

The first run (or `POST /api/refresh` with the token) publishes the first
snapshot; until then the site serves the catalog committed in
`data/catalog.json`.

## Running it locally

```bash
bun install
bun run generate-types                          # writes .cloudflare/types
cf d1 migrations apply <database-id> --local # or point the prepared sqlite at migrations/
printf 'COLLECT_TOKEN=dev-token\n' > .dev.vars
bun run dev
curl -X POST -H 'authorization: Bearer dev-token' http://localhost:4321/api/refresh
curl -s http://localhost:4321/api/status.json
```

`bun run dev` renders from the local D1 database and falls back to the bundled
catalog when it has no snapshot. The refresh takes about 30 seconds: one
models.dev download and five vendor pages, three of them through the browser.

`bun run check` runs the repository gates (validate, typecheck, lint, tests, build).
`bun run` runs each package binary on the runtime it declares, so `astro` and `cf` run
on Node for `build`, `dev`, `preview`, `typecheck` and `deploy`: those commands load
`cloudflare.config.ts`, which `@cloudflare/config` refuses to load on Bun
(`cloudflare.config.ts loading is not supported on Bun. Please use Node.js v22.18.0 or
higher.`) because it uses `module.registerHooks`, which requires Node >= 22.18
(`engines.node` in `package.json`). `bun --bun run build` and `bun --bun run typecheck` fail by design; use the
commands without `--bun`. The scripts, tests, lint, validation and CI use Bun.
The collector's own tests live in `worker/refresh/pipeline.test.ts` and cover the
catalog port (a committed models.dev subset is pushed through both
`scripts/extract.mjs` and `worker/refresh/catalog.ts`, and catalog, coverage and
join report must match), the validation rules, the completeness guard, the page
checks against a 404, a redesigned page and a failed fetch that only the browser
can rescue, the diff, and the publication paths against a fake D1 that enforces
the published-checksum index, including the lost race and the revert.
