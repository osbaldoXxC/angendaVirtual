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

  const totals = Object.fromEntries(
    METRICS.map((name) => [name, { covered: 0, total: 0 }]),
  );
  for (const { file, s, f, b } of sources.values()) {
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
