import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createCoverageSnapshot } from "../experiments/coverage-source-snapshot.mjs";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});
function repository() {
  const root = mkdtempSync(join(tmpdir(), "agenda-coverage-fixture-"));
  roots.push(root);
  const git = (...args: string[]) => {
    const result = spawnSync("git", ["-C", root, ...args], {
      encoding: "utf8",
    });
    if (result.status !== 0) throw new Error("Synthetic Git fixture failed");
    return result.stdout.trim();
  };
  git("init");
  const write = (path: string, text = "export const example = 1;\n") => {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  write("apps/backend/src/unvisited.ts");
  write("packages/shared/src/value.ts");
  write("apps/backend/tests/example.ts");
  write("apps/backend/src/value.test.ts");
  write("apps/backend/src/types.d.ts");
  write("apps/backend/vitest.config.mjs");
  git("add", "--", "apps", "packages");
  git(
    "-c",
    "user.name=Synthetic",
    "-c",
    "user.email=synthetic@example.invalid",
    "commit",
    "-m",
    "synthetic coverage fixture",
  );
  return { root, git, write };
}

describe("coverage source snapshot", () => {
  it("captures revision and every application source without tests/config/types", () => {
    const { root, git } = repository();
    const snapshot = createCoverageSnapshot(root);
    expect(snapshot.revision).toBe(git("rev-parse", "HEAD"));
    const hash = createHash("sha256")
      .update("export const example = 1;\n")
      .digest("hex");
    expect(snapshot.sourceDigests).toEqual({
      "apps/backend/src/unvisited.ts": hash,
      "packages/shared/src/value.ts": hash,
    });
  });
  it("refuses modified, staged, untracked and deleted application sources", () => {
    for (const state of ["modified", "staged", "untracked", "deleted"]) {
      const { root, git, write } = repository();
      if (state === "untracked") write("apps/backend/src/new.ts");
      else if (state === "deleted")
        rmSync(join(root, "apps/backend/src/unvisited.ts"));
      else
        write("apps/backend/src/unvisited.ts", "export const example = 2;\n");
      if (state === "staged") git("add", "--", "apps");
      expect(() => createCoverageSnapshot(root)).toThrow("committed and clean");
    }
  });
});
