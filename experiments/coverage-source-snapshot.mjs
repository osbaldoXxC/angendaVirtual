import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { relative, resolve } from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { applicationCoverage } from "../coverage.config.mjs";

// Resolve the same locked matcher as Vitest, including its treatment of
// hidden source directories. No separate glob implementation is needed.
const require = createRequire(import.meta.url);
const vitestRequire = createRequire(require.resolve("vitest/package.json"));
const picomatch = vitestRequire("picomatch");
const include = picomatch(applicationCoverage.include, { dot: true });
const exclude = picomatch(applicationCoverage.exclude, { dot: true });

function isApplicationSource(file) {
  return include(file) && !exclude(file);
}

function hasIgnoredSource(root, relativePath) {
  const path = relativePath.replace(/\/$/, "");
  if (path.split("/").includes("node_modules")) return false;
  const absolute = resolve(root, path);
  const stat = lstatSync(absolute);
  if (stat.isSymbolicLink()) return true;
  if (!stat.isDirectory()) return isApplicationSource(path);
  return readdirSync(absolute).some((entry) =>
    hasIgnoredSource(root, path + "/" + entry),
  );
}

/** Capture committed application sources, including files never hit by tests. */
export function createCoverageSnapshot(root) {
  root = realpathSync.native(resolve(root));
  const git = (...args) => {
    const result = spawnSync("git", ["-C", root, ...args], {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    });
    if (result.error || result.status !== 0)
      throw new Error("Cannot verify coverage source repository");
    return result.stdout;
  };
  const gitRoot = realpathSync.native(
    git("rev-parse", "--show-toplevel").trim(),
  );
  if (relative(root, gitRoot) !== "")
    throw new Error("Coverage root must be the repository root");
  const assertClean = () => {
    if (git("status", "--porcelain", "--untracked-files=all"))
      throw new Error("Coverage repository must be committed and clean");
    const ignored = git(
      "ls-files",
      "--others",
      "--ignored",
      "--exclude-standard",
      "--directory",
      "--no-empty-directory",
      "-z",
      "--",
      "apps",
      "packages",
    )
      .split("\0")
      .filter(Boolean);
    // Ignored build output still counts if it matches the source inventory.
    if (ignored.some((file) => hasIgnoredSource(root, file)))
      throw new Error(
        "Ignored application paths prevent complete coverage inventory",
      );
  };
  assertClean();
  const revision = git("rev-parse", "HEAD").trim();
  const sources = git("ls-files", "-z", "--", "apps", "packages")
    .split("\0")
    .filter(Boolean)
    .filter(isApplicationSource)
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

/** Recheck a snapshot after instrumentation; never relabel a changed tree. */
export function verifyCoverageSnapshot(snapshot) {
  const current = createCoverageSnapshot(snapshot.root);
  if (!isDeepStrictEqual(current, snapshot))
    throw new Error("Coverage sources changed since measurement started");
  return current;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  process.stdout.write(
    `${JSON.stringify(createCoverageSnapshot(process.cwd()), null, 2)}\n`,
  );
