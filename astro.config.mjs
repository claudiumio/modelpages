import cloudflare from "@astrojs/cloudflare";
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
});
