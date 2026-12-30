import { it } from "vitest";

// Loaded only by the dedicated Docker campaign. The probe asserts the actual
// HTTP, custody, database and PITR outcomes and owns its disposable cluster.
it("reconciles protected agenda writes after loss of the primary", async () => {
  await import("./verify-agenda-recovery.mts");
}, 300_000);
