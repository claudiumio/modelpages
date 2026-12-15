import cloudflare from "@astrojs/cloudflare";
import react from "@astrojs/react";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://modelpages.aeglelabs.dev",
  integrations: [react()],
  adapter: cloudflare({ imageService: "passthrough" }),
  output: "server",
  session: false,
});
