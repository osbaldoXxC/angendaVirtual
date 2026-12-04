import { describe, expect, it } from "vitest";
import manifest from "../package.json" with { type: "json" };

describe("monorepo", () => {
  it("requires the Node patch with stable async Argon2 support", () => {
    expect(manifest.private).toBe(true);
    expect(manifest.engines.node).toBe(">=24.22.3 <25");
  });

  it("pins the package manager used to generate the lockfile", () => {
    expect(manifest.packageManager).toMatch(/^pnpm@\d+\.\d+\.\d+$/);
  });
});
