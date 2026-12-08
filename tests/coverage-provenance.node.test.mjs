import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregateCoverageReports } from "../experiments/coverage-aggregate.mjs";

const expected = { "apps/a.js": "a".repeat(64) };
const report = (provider, revision = "fixture-revision") => ({ provider, revision });

test("rejects unknown or missing providers instead of accepting an extra report", () => {
  for (const invalid of [report("other"), report(undefined), null]) {
    assert.throws(
      () => aggregateCoverageReports([report("v8"), report("istanbul"), invalid], expected),
      /provider or revision is invalid/,
    );
  }
});

test("rejects empty, non-string or mismatched revisions", () => {
  for (const revision of ["", "   ", 42, null]) {
    assert.throws(
      () => aggregateCoverageReports([report("v8", revision), report("istanbul", revision)], expected),
      /provider or revision is invalid/,
    );
  }
  assert.throws(
    () => aggregateCoverageReports([report("v8", "one"), report("istanbul", "two")], expected),
    /same source revision/,
  );
});

test("accepts compatible provider metadata and counts the shared source once", () => {
  const loc = { start: { line: 1, column: 0 }, end: { line: 1, column: 1 } };
  const file = {
    path: "/repo/apps/a.js",
    statementMap: { 0: loc },
    fnMap: { 0: { name: "f", decl: loc, loc, line: 1 } },
    branchMap: { 0: { type: "if", loc, locations: [loc, loc] } },
    s: { 0: 1 }, f: { 0: 1 }, b: { 0: [1, 0] },
  };
  const build = (provider) => ({
    ...report(provider), root: "/repo", sourceDigests: expected, files: { a: file },
  });
  const result = aggregateCoverageReports([build("v8"), build("istanbul")], expected);
  assert.deepEqual(result.branches, { covered: 1, total: 2, pct: 50 });
  assert.deepEqual(result.statements, { covered: 1, total: 1, pct: 100 });
});
