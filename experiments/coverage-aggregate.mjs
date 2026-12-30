import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { posix, win32 } from "node:path";

const METRICS = ["statements", "branches", "functions", "lines"];

function canonicalPath(root, sourcePath) {
  if (typeof root !== "string" || typeof sourcePath !== "string")
    throw new TypeError("Coverage paths must be strings");
  const path = /^[A-Za-z]:[\\/]/.test(root) ? win32 : posix;
  const base = path.resolve(root);
  const absolute = path.isAbsolute(sourcePath)
    ? path.resolve(sourcePath)
    : path.resolve(base, sourcePath);
  const relative = path.relative(base, absolute).replaceAll("\\", "/");
  if (
    !relative ||
    relative === ".." ||
    relative.startsWith("../") ||
    path.isAbsolute(relative)
  )
    throw new Error("Coverage source escapes its repository root");
  return relative;
}

function validCounters(counts, map, label) {
  const countKeys = Object.keys(counts ?? {}).sort();
  const mapKeys = Object.keys(map ?? {}).sort();
  if (!isDeepStrictEqual(countKeys, mapKeys))
    throw new Error(`Coverage ${label} counters do not match their map`);
  const values =
    label === "branch" ? Object.values(counts).flat() : Object.values(counts);
  for (const count of values) {
    if (!Number.isSafeInteger(count) || count < 0)
      throw new Error(`Coverage ${label} counter is invalid`);
  }
}

export function validateFile(file) {
  validCounters(file.s, file.statementMap, "statement");
  validCounters(file.f, file.fnMap, "function");
  validCounters(file.b, file.branchMap, "branch");
  for (const [id, branch] of Object.entries(file.branchMap)) {
    if (
      !Array.isArray(branch.locations) ||
      !Array.isArray(file.b[id]) ||
      branch.locations.length !== file.b[id].length
    )
      throw new Error("Coverage branch locations and counters differ");
  }
  for (const statement of Object.values(file.statementMap)) {
    if (
      !Number.isSafeInteger(statement.start?.line) ||
      statement.start.line < 1
    )
      throw new Error("Coverage statement source line is invalid");
  }
}

function maps(file) {
  return {
    statementMap: file.statementMap,
    fnMap: file.fnMap,
    branchMap: file.branchMap,
    inputSourceMap: file.inputSourceMap ?? null,
  };
}

function metric(covered, total) {
  if (total === 0)
    throw new Error("Coverage metric has no verifiable elements");
  return { covered, total, pct: Math.floor((covered / total) * 10000) / 100 };
}

/** Merge compatible Istanbul JSON element maps from V8 and Istanbul providers. */
export function aggregateCoverageReports(reports, expectedSourceDigests) {
  if (!Array.isArray(reports) || reports.length < 2)
    throw new Error("Both V8 and Istanbul reports are required");
  if (!expectedSourceDigests || Object.keys(expectedSourceDigests).length === 0)
    throw new Error("Expected source manifest is required");

  const providers = new Set(reports.map((report) => report.provider));
  if (!providers.has("v8") || !providers.has("istanbul"))
    throw new Error("Coverage providers must include V8 and Istanbul");
  const revisions = new Set(reports.map((report) => report.revision));
  if (revisions.size !== 1 || !reports[0].revision)
    throw new Error("Coverage reports must use the same source revision");

  const expected = new Map(Object.entries(expectedSourceDigests));
  for (const [source, digest] of expected) {
    if (
      source.startsWith("/") ||
      source.includes("\\") ||
      source
        .split("/")
        .some((part) => part === "" || part === "." || part === "..") ||
      !/^[a-f0-9]{64}$/.test(digest)
    )
      throw new Error("Expected source manifest is invalid");
  }
  const sourceDigests = reports[0].sourceDigests;
  if (!isDeepStrictEqual(sourceDigests, expectedSourceDigests))
    throw new Error("Coverage source manifest does not match expected sources");
  for (const report of reports) {
    if (!isDeepStrictEqual(report.sourceDigests, sourceDigests))
      throw new Error("Coverage reports were collected from different sources");
  }

  const sources = new Map();
  for (const report of reports) {
    if (!report.files || typeof report.files !== "object")
      throw new Error("Coverage report has no file map");
    const reportedSources = new Set();
    for (const file of Object.values(report.files)) {
      validateFile(file);
      const source = canonicalPath(report.root, file.path);
      if (!expected.has(source))
        throw new Error(`Unexpected coverage source: ${source}`);
      if (reportedSources.has(source))
        throw new Error("Coverage report repeats canonical source: " + source);
      reportedSources.add(source);
      const prior = sources.get(source);
      if (!prior) {
        sources.set(source, {
          file,
          s: { ...file.s },
          f: { ...file.f },
          b: structuredClone(file.b),
        });
        continue;
      }
      if (!isDeepStrictEqual(maps(prior.file), maps(file)))
        throw new Error(`Shared source maps are incompatible: ${source}`);
      for (const id of Object.keys(prior.s))
        prior.s[id] = Number(prior.s[id] > 0 || file.s[id] > 0);
      for (const id of Object.keys(prior.f))
        prior.f[id] = Number(prior.f[id] > 0 || file.f[id] > 0);
      for (const id of Object.keys(prior.b))
        prior.b[id] = prior.b[id].map((count, index) =>
          Number(count > 0 || file.b[id][index] > 0),
        );
    }
  }
  if (
    !isDeepStrictEqual([...sources.keys()].sort(), [...expected.keys()].sort())
  )
    throw new Error("Coverage reports omit expected sources");

  return summarizeCoverage(sources.values());
}

function summarizeCoverage(sources) {
  const totals = Object.fromEntries(
    METRICS.map((name) => [name, { covered: 0, total: 0 }]),
  );
  for (const { file, s, f, b } of sources) {
    const add = (metricName, counts) => {
      totals[metricName].covered += counts.filter((count) => count > 0).length;
      totals[metricName].total += counts.length;
    };
    add("statements", Object.values(s));
    add("functions", Object.values(f));
    add("branches", Object.values(b).flat());
    const lines = new Map();
    for (const [id, statement] of Object.entries(file.statementMap))
      lines.set(
        statement.start.line,
        (lines.get(statement.start.line) ?? false) || s[id] > 0,
      );
    add("lines", [...lines.values()].map(Number));
  }
  return Object.fromEntries(
    METRICS.map((name) => [
      name,
      metric(totals[name].covered, totals[name].total),
    ]),
  );
}

/** Use the native client's Istanbul-compatible map and V8 for all other
 * sources. Each input must independently cover the entire expected inventory. */
export function aggregateApplicationCoverage(
  v8,
  istanbul,
  expectedSourceDigests,
) {
  if (
    v8.provider !== "v8" ||
    istanbul.provider !== "istanbul" ||
    !v8.revision ||
    v8.revision !== istanbul.revision
  )
    throw new Error(
      "Application coverage requires V8 and Istanbul at the same revision",
    );

  const expected = Object.keys(expectedSourceDigests);
  const native = (source) => source.startsWith("apps/mobile/");
  if (!expected.some(native) || expected.every(native))
    throw new Error("Application coverage needs native and non-native sources");

  function project(report, useSource) {
    if (!isDeepStrictEqual(report.sourceDigests, expectedSourceDigests))
      throw new Error(
        "Coverage source manifest does not match expected sources",
      );
    const files = {};
    const observed = new Set();
    for (const file of Object.values(report.files)) {
      validateFile(file);
      const source = canonicalPath(report.root, file.path);
      if (!Object.hasOwn(expectedSourceDigests, source) || observed.has(source))
        throw new Error("Unexpected or repeated application source: " + source);
      observed.add(source);
      if (useSource(source)) files[source] = file;
    }
    if (observed.size !== expected.length)
      throw new Error("Application coverage input omits expected sources");
    return { ...report, files };
  }

  return aggregateCoverageReports(
    [project(v8, (source) => !native(source)), project(istanbul, native)],
    expectedSourceDigests,
  );
}

function completeRange(range) {
  const { start, end } = range ?? {};
  return (
    [start, end].every(
      (point) =>
        Number.isSafeInteger(point?.line) &&
        point.line > 0 &&
        Number.isSafeInteger(point.column) &&
        point.column >= 0,
    ) &&
    (end.line > start.line ||
      (end.line === start.line && end.column > start.column))
  );
}

// ast-v8-to-istanbul serializes an end-of-line Infinity as JSON null.
// Resolve only that sentinel, using the exact source bytes that were measured.
function resolveLineEnds(file, lines) {
  const copy = structuredClone(file);
  function resolve(range) {
    const end = range?.end;
    if (end?.column !== null || !Number.isSafeInteger(end.line)) return;
    const line = lines[end.line - 1];
    if (line !== undefined) end.column = line.length;
  }
  for (const range of Object.values(copy.statementMap)) resolve(range);
  for (const fn of Object.values(copy.fnMap)) {
    resolve(fn.decl);
    resolve(fn.loc);
  }
  for (const branch of Object.values(copy.branchMap)) {
    resolve(branch.loc);
    branch.locations.forEach(resolve);
  }
  return copy;
}

function uniqueElements(elements, complete) {
  const signatures = new Map();
  for (const [id, element] of Object.entries(elements)) {
    if (!complete(element)) continue;
    const key = JSON.stringify(element, (_property, value) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((key) => [key, value[key]]),
          )
        : value,
    );
    signatures.set(key, signatures.has(key) ? null : id);
  }
  return signatures;
}

const matchableMaps = [
  ["statementMap", "s", completeRange],
  [
    "fnMap",
    "f",
    (fn) =>
      typeof fn?.name === "string" &&
      completeRange(fn.decl) &&
      completeRange(fn.loc),
  ],
  [
    "branchMap",
    "b",
    (branch) =>
      typeof branch?.type === "string" &&
      (!Object.hasOwn(branch, "loc") || completeRange(branch.loc)) &&
      branch.locations.length > 0 &&
      branch.locations.every(completeRange) &&
      new Set(
        branch.locations.map(
          ({ start, end }) =>
            `${start.line}:${start.column}-${end.line}:${end.column}`,
        ),
      ).size === branch.locations.length,
  ],
];

/** Supplement the Vitest V8 denominator with unambiguous Edge V8 hits.
 * This diagnostic is independent of the strict V8/Istanbul gate. */
export function overlayEdgeCoverage(base, edge, istanbul, readSource) {
  if (
    base.provider !== "v8" ||
    edge.provider !== "v8" ||
    !base.revision ||
    edge.revision !== base.revision ||
    !isDeepStrictEqual(base.sourceDigests, edge.sourceDigests)
  )
    throw new Error("Edge and Vitest require the same V8 source snapshot");
  if (
    !base.sourceDigests ||
    !base.files ||
    !Array.isArray(edge.bundles) ||
    !edge.bundles.length
  )
    throw new Error("Incomplete Edge or Vitest coverage report");

  const sources = new Map();
  for (const file of Object.values(base.files)) {
    validateFile(file);
    const source = canonicalPath(base.root, file.path);
    if (
      !Object.hasOwn(base.sourceDigests, source) ||
      !/^[a-f0-9]{64}$/.test(base.sourceDigests[source]) ||
      sources.has(source)
    )
      throw new Error("Invalid or repeated Vitest coverage source: " + source);
    sources.set(source, {
      file,
      s: { ...file.s },
      f: { ...file.f },
      b: structuredClone(file.b),
    });
  }
  if (sources.size !== Object.keys(base.sourceDigests).length)
    throw new Error("Vitest coverage omits expected sources");

  function summarize() {
    if (istanbul === undefined) return summarizeCoverage(sources.values());
    // Keep the original V8 maps and replace only the counters. The application
    // aggregate validates both inventories and uses Istanbul for native files.
    const files = {};
    for (const [source, { file, s, f, b }] of sources) {
      files[source] = { ...file, s, f, b };
    }
    return aggregateApplicationCoverage(
      { ...base, files },
      istanbul,
      base.sourceDigests,
    );
  }

  const baseline = summarize();
  const seenBundles = new Set();
  const seenSources = new Set();
  for (const { digest, files } of edge.bundles) {
    if (!/^[a-f0-9]{64}$/.test(digest) || seenBundles.has(digest) || !files)
      throw new Error("Invalid or repeated Edge bundle");
    seenBundles.add(digest);
    for (const [source, file] of Object.entries(files)) {
      validateFile(file);
      const target = sources.get(source);
      if (!target || canonicalPath(base.root, file.path) !== source)
        throw new Error(
          "Unexpected or mismatched Edge coverage source: " + source,
        );
      seenSources.add(source);
      let original = target.file;
      let browser = file;
      if (readSource) {
        const bytes = readSource(source);
        if (
          createHash("sha256").update(bytes).digest("hex") !==
          base.sourceDigests[source]
        )
          throw new Error(
            "Source bytes differ from the measured revision: " + source,
          );
        const lines = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
          .decode(bytes)
          .split(/\r\n|\r|\n/);
        original = resolveLineEnds(original, lines);
        browser = resolveLineEnds(file, lines);
      }
      if (
        !isDeepStrictEqual(
          original.inputSourceMap ?? null,
          file.inputSourceMap ?? null,
        )
      )
        continue;
      for (const [map, counts, complete] of matchableMaps) {
        const available = uniqueElements(browser[map], complete);
        for (const [signature, id] of uniqueElements(original[map], complete)) {
          const match = available.get(signature);
          if (
            id == null ||
            match == null ||
            !isDeepStrictEqual(original[map][id], browser[map][match])
          )
            continue;
          if (counts === "b") {
            target.b[id] = target.b[id].map((count, index) =>
              Number(count > 0 || file.b[match][index] > 0),
            );
          } else {
            target[counts][id] = Number(
              target[counts][id] > 0 || file[counts][match] > 0,
            );
          }
        }
      }
    }
  }
  return {
    revision: base.revision,
    edgeSources: seenSources.size,
    baseline,
    supplemented: summarize(),
  };
}

/** AP763 fixture check only. A complete matrix does not certify a release. */
export function aggregateWithCriticalScenarios(
  reports,
  expectedSourceDigests,
  { revision, required, results },
) {
  if (
    typeof revision !== "string" ||
    !revision.trim() ||
    reports[0]?.revision !== revision
  )
    throw new Error("Critical scenarios must match coverage revision");
  const metrics = aggregateCoverageReports(reports, expectedSourceDigests);
  if (!Array.isArray(required) || !required.length || !Array.isArray(results))
    throw new Error("Critical scenario inventory and results are required");
  const remaining = new Set();
  for (const id of required) {
    if (typeof id !== "string" || !id || id.trim() !== id || remaining.has(id))
      throw new Error("Invalid critical scenario inventory");
    remaining.add(id);
  }
  for (const { id, revision: observed, status } of results) {
    if (!remaining.delete(id))
      throw new Error("Unexpected or duplicate critical scenario");
    if (observed !== revision || status !== "PASS")
      throw new Error("Critical scenario lacks a current PASS: " + id);
  }
  if (remaining.size)
    throw new Error("Missing critical scenarios: " + [...remaining].join(", "));
  return metrics;
}
