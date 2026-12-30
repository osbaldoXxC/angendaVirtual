import { defineConfig } from "vitest/config";
import { applicationCoverage } from "../../../coverage.config.mjs";

export default defineConfig({
  test: {
    include: [
      "apps/backend/tests/rpo-*.test.ts",
      "apps/backend/tests/agenda-rpo-rollback.integration.test.ts",
      "infra/recovery/local/agenda-recovery.vitest.mts",
    ],
    fileParallelism: false,
    coverage: {
      ...applicationCoverage,
      include: [
        "apps/backend/src/rpo-evidence.ts",
        "apps/backend/src/rpo-write-authority.ts",
      ],
      reportsDirectory: "coverage/rpo",
    },
  },
});
