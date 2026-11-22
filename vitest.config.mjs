import { configDefaults, defineConfig } from "vitest/config";
import { applicationCoverage } from "./coverage.config.mjs";

export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, "**/*.integration.test.ts"],
    coverage: applicationCoverage,
  },
});
