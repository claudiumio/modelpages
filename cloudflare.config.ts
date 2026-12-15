import { bindings, defineConfig, triggers } from "cf/config";

// Created in the account on 2026-12-15 (region WNAM). Override with
// MODELPAGES_D1_ID for a staging database.
const DATABASE_ID = process.env.MODELPAGES_D1_ID ?? "77e96059-1815-4c9b-8061-7eede6e640fb";

import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

// One Worker: Astro renders the directory from the current D1 snapshot, and the
// same deployment carries the six-hour collection cron that publishes it.
export default defineConfig({
  worker: {
    name: "modelpages",
    compatibilityDate: "2026-12-08",
    compatibilityFlags: ["nodejs_compat"],
    workersDev: false,
    observability: { enabled: true },
    assets: { notFoundHandling: "404-page" },
    domains: ["modelpages.aeglelabs.dev"],
    entrypoint,
    triggers: [triggers.scheduled({ schedule: "23 */6 * * *" })],
    env: {
      DB: bindings.d1({ name: "modelpages", id: DATABASE_ID }),
      ASSETS: bindings.assets(),
      BROWSER: bindings.browser(),
      FIRECRAWL_API_KEY: bindings.secret(),
      COLLECT_TOKEN: bindings.secret(),
    },
  },
});
