import { bindings, defineConfig } from "cf/config";

// Created in the account on 2026-12-15 (region WNAM). Override with
// MODELPAGES_D1_ID for a staging database.
const DATABASE_ID = process.env.MODELPAGES_D1_ID ?? "77e96059-1815-4c9b-8061-7eede6e640fb";

import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

// One Worker: Astro renders the directory from the current D1 snapshot, and the
// same deployment carries the collection that publishes it. The schedule is
// external (`.github/workflows/refresh.yml`) because the account's Workers Free
// limit is five cron triggers and the other sites already hold the slots.
export default defineConfig({
  worker: {
    name: "modelpages",
    compatibilityDate: "2026-12-08",
    compatibilityFlags: ["nodejs_compat"],
    // The schedule posts to the workers.dev host, because the site domain's zone
    // runs Bot Fight Mode and challenges the GitHub runner; a deploy must keep that
    // host alive, and worker/index.ts serves only /api/ on it.
    workersDev: true,
    observability: { enabled: true },
    assets: { notFoundHandling: "404-page" },
    domains: ["modelpages.aeglelabs.dev"],
    entrypoint,
    env: {
      DB: bindings.d1({ name: "modelpages", id: DATABASE_ID }),
      ASSETS: bindings.assets(),
      BROWSER: bindings.browser(),
      FIRECRAWL_API_KEY: bindings.secret(),
      COLLECT_TOKEN: bindings.secret(),
    },
  },
});
