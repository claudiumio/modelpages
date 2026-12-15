/// <reference types="vitest/config" />
import { getViteConfig } from "astro/config";

export default getViteConfig({
  test: { include: ["src/**/*.test.ts", "worker/**/*.test.ts", "scripts/**/*.test.ts"] },
});
