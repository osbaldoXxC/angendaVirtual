import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { matchesGlob, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { applicationCoverage } from "../coverage.config.mjs";

/** Capture committed application sources, including files never hit by tests. */
export function createCoverageSnapshot(root) {
  root = resolve(root);
  const git = (...args) => {
    const result = spawnSync("git", ["-C", root, ...args], {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    });
    if (result.error || result.status !== 0)
      throw new Error("Cannot verify coverage source repository");
    return result.stdout;
  };
  if (resolve(git("rev-parse", "--show-toplevel").trim()) !== root)
    throw new Error("Coverage root must be the repository root");
  const assertClean = () => {
    if (
      git(
        "status",
        "--porcelain",
        "--untracked-files=all",
        "--",
        "apps",
        "packages",
      )
    )
      throw new Error("Coverage application tree must be committed and clean");
  };
  assertClean();
  const revision = git("rev-parse", "HEAD").trim();
  const sources = git("ls-files", "-z", "--", "apps", "packages")
    .split("\0")
    .filter(Boolean)
    .filter((file) =>
      applicationCoverage.include.some((pattern) => matchesGlob(file, pattern)),
    )
    .filter(
      (file) =>
        !applicationCoverage.exclude.some((pattern) =>
          matchesGlob(file, pattern),
        ),
    )
    .sort();
  if (sources.length === 0)
    throw new Error("No application sources to measure");
  const sourceDigests = Object.fromEntries(
    sources.map((file) => {
      const absolute = resolve(root, file);
      if (!lstatSync(absolute).isFile())
        throw new Error("Coverage sources must be regular files");
      return [
        file,
        createHash("sha256").update(readFileSync(absolute)).digest("hex"),
      ];
    }),
  );
  assertClean();
  if (git("rev-parse", "HEAD").trim() !== revision)
    throw new Error("Coverage source revision changed during snapshot");
  return { root, revision, sourceDigests };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  process.stdout.write(
    `${JSON.stringify(createCoverageSnapshot(process.cwd()), null, 2)}\n`,
  );
