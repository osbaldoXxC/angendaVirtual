import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createCoverageSnapshot,
  verifyCoverageSnapshot,
} from "../experiments/coverage-source-snapshot.mjs";
import { collectCoverageReport } from "../experiments/coverage-collect.mjs";
import { existsSync } from "node:fs";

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
  it("binds only a fresh complete report and removes temporary outputs", async () => {
    const { root } = repository();
    let output = "";
    const result = await collectCoverageReport(root, "v8", (directory) => {
      output = directory;
      const files = Object.fromEntries(
        Object.keys(createCoverageSnapshot(root).sourceDigests).map((path) => [
          path,
          {
            path: join(root, path),
            statementMap: {},
            fnMap: {},
            branchMap: {},
            s: {},
            f: {},
            b: {},
          },
        ]),
      );
      writeFileSync(
        join(directory, "coverage-final.json"),
        JSON.stringify(files),
      );
    });
    expect(result.provider).toBe("v8");
    expect(result.reportDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(existsSync(output)).toBe(false);
    await expect(collectCoverageReport(root, "v8", () => {})).rejects.toThrow();
    await expect(
      collectCoverageReport(root, "v8", (directory) => {
        writeFileSync(join(directory, "coverage-final.json"), "{}");
      }),
    ).rejects.toThrow("sources differ");
    await expect(
      collectCoverageReport(root, "v8", () => {
        throw new Error("synthetic failed measurement");
      }),
    ).rejects.toThrow("synthetic failed measurement");
  });
  it("rejects ignored application output and uncommitted coverage configuration", () => {
    const { root, git, write } = repository();
    write(".gitignore", "dist/\n");
    write("coverage.config.mjs", "export const marker = 1;\n");
    git("add", "--", ".gitignore", "coverage.config.mjs");
    git(
      "-c",
      "user.name=Synthetic",
      "-c",
      "user.email=synthetic@example.invalid",
      "commit",
      "-m",
      "synthetic coverage config",
    );
    const before = createCoverageSnapshot(root);
    write("coverage.config.mjs", "export const marker = 2;\n");
    expect(() => verifyCoverageSnapshot(before)).toThrow("committed and clean");
    write("coverage.config.mjs", "export const marker = 1;\n");
    write("apps/backend/dist/unvisited.js");
    expect(() => verifyCoverageSnapshot(before)).toThrow(
      "Ignored application paths",
    );
  });
  it("checks both source bytes and revision after measurement", () => {
    const { root, git, write } = repository();
    const snapshot = createCoverageSnapshot(root);
    expect(verifyCoverageSnapshot(snapshot)).toEqual(snapshot);
    const changedHash = structuredClone(snapshot);
    changedHash.sourceDigests["apps/backend/src/unvisited.ts"] = "0".repeat(64);
    expect(() => verifyCoverageSnapshot(changedHash)).toThrow(
      "sources changed",
    );
    write("apps/backend/src/unvisited.ts", "export const example = 2;\n");
    expect(() => verifyCoverageSnapshot(snapshot)).toThrow(
      "committed and clean",
    );
    git("add", "--", "apps");
    git(
      "-c",
      "user.name=Synthetic",
      "-c",
      "user.email=synthetic@example.invalid",
      "commit",
      "-m",
      "synthetic changed source",
    );
    expect(() => verifyCoverageSnapshot(snapshot)).toThrow("sources changed");
  });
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
