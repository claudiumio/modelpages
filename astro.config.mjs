import cloudflare from "@astrojs/cloudflare";
import { cacheCloudflare } from "@astrojs/cloudflare/cache";
import react from "@astrojs/react";
import { defineConfig } from "astro/config";

// Vitest loads this config through getViteConfig; the Cloudflare plugin expects the
// worker build and cannot run inside the test runner, so it stays out of unit tests.
const adapter = process.env.VITEST ? {} : { adapter: cloudflare({ imageService: "passthrough" }) };

export default defineConfig({
  site: "https://modelpages.aeglelabs.dev",
  integrations: [react()],
  ...adapter,
  output: "server",
  session: false,
  cache: {
    provider: cacheCloudflare(),
  },
  routeRules: {
    "/": { maxAge: 300, swr: 60 },
    "/about/": { maxAge: 300, swr: 60 },
    "/sources/": { maxAge: 300, swr: 60 },
    "/models/[...slug]": { maxAge: 300, swr: 60 },
    "/plans/[...slug]": { maxAge: 300, swr: 60 },
  },
});
