# How the catalog stays current

ModelPages publishes what the vendors print. The site reads the current catalog
from a D1 snapshot, and a cron trigger in the same Worker rebuilds that snapshot
every six hours: models.dev for specs and the plan-to-model join, the vendors'
own pages for price strings, quotas and privacy clauses. An update needs no
rebuild, no pull request and no approval; a code change still does.

```mermaid
flowchart LR
  cron["Cron 23 */6 * * *"] --> collect["collect"]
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

| Change | Handled by the cron | Needs a human |
| --- | --- | --- |
| Model added, removed or changed in models.dev | yes — new models get pages on the next pass | — |
| Plan-to-model join changed | yes — recorded in the snapshot and shown on /sources | a look when a served model disappears |
| Price string still on the vendor page | yes — confirmed every six hours | — |
| Price changed, page redesigned, page down | no — the last verified record stays and the plan is flagged | re-read the page and edit `curated/` |
| Quotas and privacy clauses | re-read from the page, reported per run | edited by hand in `curated/` |
| A new subscription appears on models.dev | no — `registry/plans.json` is editorial | add the plan there, then curate it |

Curated facts live in `curated/*.json`, which is compiled into the Worker and the page readers; a curation change ships with the next deploy, not with the next cron tick.

The collector never invents a number. It re-reads the page each verified plan
cites and checks that the recorded `as_published` strings are still printed
there. When they are not, the catalog keeps the last verified record, the run is
flagged with the page, the HTTP status or the strings that went missing, and the
observed dollar amounts on the page are listed on `/sources` so a human can
re-curate with the real numbers. Nothing is rewritten in silence.

## Publication rules

- A run builds a complete catalog, validates it with the same invariants as
  `scripts/validate.mjs`, and only then inserts a row in `snapshots`. One insert is
  the publication; readers take the newest `published` row.
- A catalog identical to the current one does not create a new row: the row's
  `checked_at` and `meta` are refreshed instead, so a quiet run writes one row.
- An invalid catalog is stored as `rejected` with the reasons and the payload for
  audit. The last `published` row keeps serving the site.
- A truncated models.dev dump is refused by a completeness guard (models, plans or
  verified plans falling below 90% of the last snapshot), mirroring the mpox panel.
- The join-baseline pin from `scripts/validate.mjs` stays a CI gate for the
  repository copy. At runtime it would block new models from entering, so join
  changes are recorded in the snapshot metadata and listed on `/sources` instead.
- Vendor pages that fail to load do not block the publication of the rest of the
  catalog; they are flagged in the snapshot metadata and on `/sources`.

## Cost and limits (Cloudflare Free, measured on the mpox account)

| Resource | This project | Free limit |
| --- | --- | --- |
| D1 rows written | 1–2 per run (4 runs/day) | 100,000/day |
| D1 rows read | 1 per page request | 5,000,000/day |
| Browser Rendering | 3–4 page renderings per run, capped at 6 | 10 minutes/day |
| Worker invocations | 4 cron runs/day plus traffic | 100,000/day |
| KV writes | none — the snapshot lives in D1 | 1,000/day |

Browser Rendering is the tightest budget: each run renders only the pages whose
served HTML does not already carry the recorded strings (today three of five),
and the reader refuses to start more than six browsers per run. A `429 Browser
time limit exceeded` shows up as a `render_failed` flag, never as a lost record.

Firecrawl is the last resort, used only when both fetch and the browser fail and
`FIRECRAWL_API_KEY` is set. One scrape is one credit; the free tier is small and
was nearly exhausted in December 2026, so the default path never touches it.

## Deploying

Code deploys by pull request, as with the rest of the site. Nothing here merges
automatically.

```bash
cf d1 create modelpages                 # once; copy the id into cloudflare.config.ts
cf d1 migrations apply <database-id>    # applies migrations/0001_snapshots.sql
cf workers secrets update COLLECT_TOKEN # optional: enables POST /api/refresh
cf workers secrets update FIRECRAWL_API_KEY # optional: fallback reader
pnpm deploy                             # builds and deploys the Worker + assets
```

Still missing before the domain serves live data (nothing in this repository can
create it):

1. a D1 database named `modelpages` in the account, with its id in
   `cloudflare.config.ts` (today the placeholder `bindings.d1({ name: "modelpages" })`
   lets Cloudflare provision it on first deploy, but the id has to be recorded so
   `cf d1 migrations apply` can find it);
2. the migration applied to that database, or the cron records
   `no such table: snapshots` and publishes nothing;
3. `COLLECT_TOKEN` set if the manual trigger should work;
4. `FIRECRAWL_API_KEY` set only if the Firecrawl fallback should be available.

The first cron run (or `POST /api/refresh` with the token) publishes the first
snapshot; until then the site serves the catalog committed in `data/catalog.json`.

## Running it locally

```bash
pnpm install
pnpm generate-types                          # writes .cloudflare/types
cf d1 migrations apply <database-id> --local # or point the prepared sqlite at migrations/
printf 'COLLECT_TOKEN=dev-token\n' > .dev.vars
pnpm dev
curl -X POST -H 'authorization: Bearer dev-token' http://localhost:4321/api/refresh
curl -s http://localhost:4321/api/status.json
```

`pnpm dev` renders from the local D1 database and falls back to the bundled
catalog when it has no snapshot. The refresh takes about 30 seconds: one
models.dev download and five vendor pages, three of them through the browser.

`pnpm check` runs the repository gates (validate, typecheck, lint, tests, build).
The collector's own tests live in `worker/refresh/pipeline.test.ts` and cover the
catalog port (byte-identical to `data/catalog.json` for the same dump), the
validation rules, the completeness guard, the page checks against a 404 and a
redesigned page, the diff and the publication paths against a fake D1.
