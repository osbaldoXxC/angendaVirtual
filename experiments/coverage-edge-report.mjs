import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import {
  createCoverageSnapshot,
  verifyCoverageSnapshot,
} from "./coverage-source-snapshot.mjs";
import { validateFile } from "./coverage-aggregate.mjs";

const capture = process.argv[2];
const output = process.argv[3];
if (!capture || !output)
  throw new Error(
    "Usage: coverage-edge-report.mjs <raw directory> <report.json>",
  );

const snapshot = createCoverageSnapshot(process.cwd());
const commands = createRequire(import.meta.url);
const provider = createRequire(commands.resolve("@vitest/coverage-v8"));
const { mergeScriptCovs } = provider("@bcoe/v8-coverage");
const { createCoverageMap } = provider("@vitest/istanbul-lib-coverage");
const { convert } = provider("ast-v8-to-istanbul");
const { parseAstAsync } = await import("vitest/node");
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

const batches = readdirSync(capture).filter((name) =>
  /^edge-\d+\.json$/.test(name),
);
if (batches.length === 0) throw new Error("No browser captures");
const bundles = new Map();
let pages = 0;
for (const name of batches) {
  const file = join(capture, name);
  if (!lstatSync(file).isFile()) throw new Error("Invalid browser capture");
  const batch = JSON.parse(readFileSync(file, "utf8"));
  if (!isDeepStrictEqual(batch.snapshot, snapshot))
    throw new Error("Edge capture belongs to another Git source snapshot");
  if (
    !Number.isSafeInteger(batch.pages) ||
    batch.pages < 1 ||
    !batch.bundles?.length
  )
    throw new Error("Browser capture contains no completed pages");
  pages += batch.pages;
  for (const bundle of batch.bundles) {
    const { samples, ...definition } = bundle;
    if (digest(bundle.code) !== bundle.id || !samples?.length)
      throw new Error("Browser capture contains an invalid bundle");
    const existing = bundles.get(bundle.id);
    if (existing && !isDeepStrictEqual(existing.definition, definition))
      throw new Error("Browser capture bundle definitions disagree");
    const group = existing ?? { definition, samples: [] };
    group.samples.push(...samples);
    bundles.set(bundle.id, group);
  }
}

const outputBundles = [];
for (const { definition, samples } of bundles.values()) {
  const { id, code, directory, sourceMap } = definition;
  if (sourceMap.sourceRoot) throw new Error("Unexpected Edge source root");
  const sources = sourceMap.sources.map((source) => resolve(directory, source));
  const relevant = new Map();
  for (const [index, absolute] of sources.entries()) {
    const name = relative(snapshot.root, absolute).replaceAll("\\", "/");
    if (!Object.hasOwn(snapshot.sourceDigests, name)) continue;
    if (relevant.has(absolute)) throw new Error("Duplicate Edge source");
    if (
      digest(sourceMap.sourcesContent[index]) !== snapshot.sourceDigests[name]
    )
      throw new Error("Edge source bytes disagree with Git: " + name);
    relevant.set(absolute, name);
  }
  if (!relevant.size)
    throw new Error("Edge bundle contains no application sources");
  const scripts = samples.map((functions, index) => ({
    scriptId: String(index),
    url: pathToFileURL(join(directory, "edge-" + id + ".js")).href,
    functions,
  }));
  const coverage = mergeScriptCovs(scripts);
  const mapped = await convert({
    code,
    sourceMap: { ...sourceMap, sources },
    coverage,
    ast: await parseAstAsync(code),
  });

  const map = createCoverageMap({});
  const files = {};
  for (const file of Object.values(mapped)) {
    if (!isAbsolute(file.path)) throw new Error("Unresolved Edge source path");
    const source = relevant.get(resolve(file.path));
    if (!source) continue;
    if (Object.hasOwn(files, source))
      throw new Error("Duplicate mapped Edge source");
    validateFile(file);
    files[source] = file;
    map.addFileCoverage(file);
  }
  if (Object.keys(files).length !== relevant.size)
    throw new Error("Edge mapping omits bundled application sources");
  outputBundles.push({
    digest: id,
    samples: samples.length,
    files,
    summary: map.getCoverageSummary().toJSON(),
  });
}
verifyCoverageSnapshot(snapshot);
writeFileSync(
  output,
  JSON.stringify({
    provider: "v8",
    revision: snapshot.revision,
    sourceDigests: snapshot.sourceDigests,
    pages,
    bundles: outputBundles,
  }),
  { flag: "wx" },
);
console.log(
  `Edge V8: ${pages} pages, ${outputBundles.length} bundles, ${snapshot.revision}`,
);
