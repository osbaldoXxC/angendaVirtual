import { defineConfig } from "vitest/config";
import { applicationCoverage } from "../../coverage.config.mjs";

export default defineConfig({
  test: {
    include: ["apps/backend/tests/**/*.integration.test.ts"],
    coverage: applicationCoverage,
  },
});
