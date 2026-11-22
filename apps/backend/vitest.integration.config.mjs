import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["apps/backend/tests/**/*.integration.test.ts"] },
});
