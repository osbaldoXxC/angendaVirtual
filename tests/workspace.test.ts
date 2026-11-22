import { describe, expect, it } from "vitest";
import manifest from "../package.json" with { type: "json" };

describe("monorepo", () => {
  it("is private and requires the approved Node major", () => {
    expect(manifest.private).toBe(true);
    expect(manifest.engines.node).toBe(">=24 <25");
  });

  it("pins the package manager used to generate the lockfile", () => {
    expect(manifest.packageManager).toMatch(/^pnpm@\d+\.\d+\.\d+$/);
  });
});
