import { defineConfig } from "vitest/config";
import { applicationCoverage } from "./coverage.config.mjs";

export default defineConfig({
  test: {
    include: [
      "tests/**/*.{test,spec}.{ts,tsx,mjs}",
      "apps/**/*.{test,spec}.{ts,tsx,mjs}",
      "packages/**/*.{test,spec}.{ts,tsx,mjs}",
    ],
    // These integration suites share a synthetic PostgreSQL coordinator slot.
    fileParallelism: false,
    env: { TZ: "UTC" },
    coverage: applicationCoverage,
  },
});
