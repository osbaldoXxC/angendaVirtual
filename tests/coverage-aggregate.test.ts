import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  aggregateApplicationCoverage,
  aggregateCoverageReports,
  aggregateWithCriticalScenarios,
  overlayEdgeCoverage,
} from "../experiments/coverage-aggregate.mjs";
import { createCoverageSnapshot } from "../experiments/coverage-source-snapshot.mjs";

const root = "C:/repo";
const digests = {
  "apps/shared/src/shared.ts": "a".repeat(64),
  "apps/web/src/web.ts": "b".repeat(64),
  "apps/mobile/src/mobile.ts": "c".repeat(64),
};
const location = (line: number) => ({
  start: { line, column: 0 },
  end: { line, column: 10 },
});

function file(path: string, s: number[], f: number[], b: number[][]) {
  const statementMap = Object.fromEntries(
    s.map((_, index) => [String(index), location(index + 1)]),
  );
  const fnMap = Object.fromEntries(
    f.map((_, index) => [
      String(index),
      {
        name: `f${index}`,
        decl: location(index + 1),
        loc: location(index + 1),
        line: index + 1,
      },
    ]),
  );
  const branchMap = Object.fromEntries(
    b.map((counts, index) => [
      String(index),
      {
        type: "if",
        loc: location(index + 1),
        locations: counts.map((_, branch) => location(branch + 1)),
      },
    ]),
  );
  return {
    path,
    inputSourceMap: null as unknown,
    statementMap,
    fnMap,
    branchMap,
    s: Object.fromEntries(s.map((count, index) => [String(index), count])),
    f: Object.fromEntries(f.map((count, index) => [String(index), count])),
    b: Object.fromEntries(b.map((counts, index) => [String(index), counts])),
  };
}

const report = (
  provider: "v8" | "istanbul",
  files: ReturnType<typeof file>[],
) => ({
  provider,
  revision: "fixture-revision",
  root,
  sourceDigests: digests,
  files: Object.fromEntries(files.map((entry) => [entry.path, entry])),
});

describe("application coverage partitioned by source", () => {
  const shared = "apps/shared/src/shared.ts";
  const web = "apps/web/src/web.ts";
  const mobile = "apps/mobile/src/mobile.ts";
  const inputs = () =>
    [
      report("v8", [
        file(shared, [1], [1], [[1, 0]]),
        file(web, [0], [], []),
        file(mobile, [1, 1, 1], [1], [[1, 1]]),
      ]),
      report("istanbul", [
        file(shared, [1, 1], [1], [[1, 1]]),
        file(web, [1, 1], [], []),
        file(mobile, [1, 0], [0], [[0, 1]]),
      ]),
    ] as const;

  it("counts each source once with its assigned provider even when the two maps differ", () => {
    const [v8, istanbul] = inputs();
    expect(() => aggregateCoverageReports([v8, istanbul], digests)).toThrow(
      "Shared source maps are incompatible",
    );
    expect(aggregateApplicationCoverage(v8, istanbul, digests)).toEqual({
      statements: { covered: 2, total: 4, pct: 50 },
      lines: { covered: 2, total: 4, pct: 50 },
      functions: { covered: 1, total: 2, pct: 50 },
      branches: { covered: 2, total: 4, pct: 50 },
    });
  });

  it("supplements web hits while preserving the native Istanbul map and counters", () => {
    const [v8, istanbul] = inputs();
    const edge = {
      ...v8,
      bundles: [
        {
          digest: "d".repeat(64),
          files: {
            [web]: file(web, [1], [], []),
            [mobile]: file(mobile, [1, 1, 1], [1], [[1, 1]]),
          },
        },
      ],
    };
    const result = overlayEdgeCoverage(v8, edge, istanbul);
    expect(result.baseline).toEqual(
      aggregateApplicationCoverage(v8, istanbul, digests),
    );
    expect(result.supplemented).toEqual({
      statements: { covered: 3, total: 4, pct: 75 },
      lines: { covered: 3, total: 4, pct: 75 },
      functions: { covered: 1, total: 2, pct: 50 },
      branches: { covered: 2, total: 4, pct: 50 },
    });
    expect(v8.files[web].s).toEqual({ "0": 0 });
    expect(() =>
      overlayEdgeCoverage(v8, edge, { ...istanbul, revision: "other" }),
    ).toThrow("same revision");
    delete istanbul.files[web];
    expect(() => overlayEdgeCoverage(v8, edge, istanbul)).toThrow(
      "omits expected sources",
    );
  });

  it("rejects omitted sources on either input even when the other provider supplies them", () => {
    const [v8, istanbul] = inputs();
    delete v8.files[mobile];
    expect(() => aggregateApplicationCoverage(v8, istanbul, digests)).toThrow(
      "omits expected sources",
    );
    const [fullV8] = inputs();
    delete istanbul.files[shared];
    expect(() =>
      aggregateApplicationCoverage(fullV8, istanbul, digests),
    ).toThrow("omits expected sources");
  });
});

describe("supplementing Vitest V8 with matching Edge elements", () => {
  const source = "apps/web/src/web.ts";
  const baseline = () =>
    report("v8", [
      file(source, [0, 0], [0], [[0, 0]]),
      file("apps/shared/src/shared.ts", [1], [], []),
      file("apps/mobile/src/mobile.ts", [0], [], []),
    ]);
  const bundle = (digest: string, entry: ReturnType<typeof file>) => ({
    digest: digest.repeat(64),
    files: { [source]: entry },
  });

  it("credits exact elements once across bundles and retains the entire Vitest denominator", () => {
    const base = baseline();
    const partial = file(source, [8, 8, 8], [8], [[0, 8]]);
    partial.statementMap["1"] = location(21);
    const duplicate = bundle("e", partial);
    const result = overlayEdgeCoverage(base, {
      ...base,
      bundles: [bundle("d", partial), duplicate],
    });
    expect(result.edgeSources).toBe(1);
    expect(result.supplemented).toEqual({
      statements: { covered: 2, total: 4, pct: 50 },
      lines: { covered: 2, total: 4, pct: 50 },
      functions: { covered: 1, total: 1, pct: 100 },
      branches: { covered: 1, total: 2, pct: 50 },
    });
    expect(base.files[source].s).toEqual({ "0": 0, "1": 0 });
  });

  it("resolves V8 line ends only with matching source bytes and a unique range", () => {
    const base = baseline();
    const bytes = Buffer.from("abcdefghij\r\nabcde📅hij\r\n");
    base.sourceDigests = {
      ...digests,
      [source]: createHash("sha256").update(bytes).digest("hex"),
    };
    const partial = file(source, [1, 1], [], []);
    for (const range of Object.values(partial.statementMap))
      Object.assign(range.end, { column: null });
    const edge = { ...base, bundles: [bundle("e", partial)] };
    expect(
      overlayEdgeCoverage(base, edge).supplemented.statements.covered,
    ).toBe(1);
    const measure = () =>
      overlayEdgeCoverage(base, edge, undefined, () => bytes);
    expect(measure().supplemented.statements).toEqual({
      covered: 3,
      total: 4,
      pct: 75,
    });
    expect(partial.statementMap["0"].end.column).toBeNull();
    expect(() =>
      overlayEdgeCoverage(base, edge, undefined, () => Buffer.from("changed")),
    ).toThrow("Source bytes differ");
    partial.statementMap["2"] = location(1);
    partial.s["2"] = 1;
    expect(measure().supplemented.statements.covered).toBe(2);
    Object.assign(partial.statementMap["1"].start, { column: null });
    expect(measure().supplemented.statements.covered).toBe(1);
  });

  it("leaves ambiguous, incomplete and reordered elements uncredited", () => {
    const base = baseline();
    const partial = file(source, [8, 8], [8], [[8, 8]]);
    partial.statementMap["1"] = partial.statementMap["0"];
    const fn = partial.fnMap["0"];
    partial.fnMap["0"] = { ...fn, decl: { start: { line: 1 } } } as typeof fn;
    partial.branchMap["0"].locations.reverse();
    const result = overlayEdgeCoverage(base, {
      ...base,
      bundles: [bundle("d", partial)],
    });
    expect(result.supplemented).toEqual(result.baseline);
  });

  it("rejects different snapshots, invalid paths and repeated bundle identities", () => {
    const base = baseline();
    const entry = file(source, [8], [8], [[8]]);
    const first = bundle("d", entry);
    expect(() =>
      overlayEdgeCoverage(base, {
        ...base,
        revision: "other",
        bundles: [first],
      }),
    ).toThrow("same V8 source snapshot");
    expect(() =>
      overlayEdgeCoverage(base, {
        ...base,
        bundles: [bundle("d", { ...entry, path: "unknown.ts" })],
      }),
    ).toThrow("mismatched Edge coverage source");
    expect(() =>
      overlayEdgeCoverage(base, { ...base, bundles: [first, first] }),
    ).toThrow("repeated Edge bundle");
  });
});

describe("strict V8 and Istanbul coverage aggregation", () => {
  it("unions shared elements once and counts files unique to each provider", () => {
    const v8 = report("v8", [
      file(`${root}/apps/shared/src/shared.ts`, [1, 0], [1], [[1, 0]]),
      file(`${root}/apps/web/src/web.ts`, [1], [1], []),
    ]);
    const istanbul = report("istanbul", [
      file(`${root}/apps/shared/src/shared.ts`, [0, 1], [0], [[0, 1]]),
      file(`${root}/apps/mobile/src/mobile.ts`, [0], [0], []),
    ]);

    expect(aggregateCoverageReports([v8, istanbul], digests)).toEqual({
      statements: { covered: 3, total: 4, pct: 75 },
      branches: { covered: 2, total: 2, pct: 100 },
      functions: { covered: 2, total: 3, pct: 66.66 },
      lines: { covered: 3, total: 4, pct: 75 },
    });
  });

  it("blocks incompatible maps, missing sources, revisions, or digests", () => {
    const v8 = report("v8", [
      file(`${root}/apps/shared/src/shared.ts`, [1, 0], [1], [[1, 0]]),
      file(`${root}/apps/web/src/web.ts`, [1], [1], []),
    ]);
    const istanbul = report("istanbul", [
      file(`${root}/apps/shared/src/shared.ts`, [0, 1], [0], [[0, 1]]),
      file(`${root}/apps/mobile/src/mobile.ts`, [0], [0], []),
    ]);
    const changedMap = structuredClone(istanbul);
    changedMap.files[`${root}/apps/shared/src/shared.ts`].branchMap["0"].type =
      "switch";
    expect(() => aggregateCoverageReports([v8, changedMap], digests)).toThrow(
      "maps are incompatible",
    );
    const changedSourceMap = structuredClone(istanbul);
    changedSourceMap.files[`${root}/apps/shared/src/shared.ts`].inputSourceMap =
      {
        version: 3,
        sources: ["other.ts"],
      };
    expect(() =>
      aggregateCoverageReports([v8, changedSourceMap], digests),
    ).toThrow("maps are incompatible");

    const missing = report("istanbul", [
      file(`${root}/apps/shared/src/shared.ts`, [0, 1], [0], [[0, 1]]),
    ]);
    expect(() => aggregateCoverageReports([v8, missing], digests)).toThrow(
      "omit expected sources",
    );

    const wrongRevision = { ...istanbul, revision: "different" };
    expect(() =>
      aggregateCoverageReports([v8, wrongRevision], digests),
    ).toThrow("same source revision");
    expect(() =>
      aggregateCoverageReports(
        [v8, { ...istanbul, sourceDigests: {} }],
        digests,
      ),
    ).toThrow("different sources");
  });

  it("rejects path escapes and malformed counters instead of undercounting", () => {
    const escaped = report("v8", [file(`${root}/../outside.ts`, [1], [1], [])]);
    const valid = report("istanbul", [
      file(`${root}/apps/shared/src/shared.ts`, [1, 1], [1], [[1, 1]]),
    ]);
    expect(() => aggregateCoverageReports([escaped, valid], digests)).toThrow(
      "escapes",
    );

    const malformed = report("v8", [
      file(`${root}/apps/shared/src/shared.ts`, [1, 1], [1], [[1, -1]]),
    ]);
    expect(() => aggregateCoverageReports([malformed, valid], digests)).toThrow(
      "counter is invalid",
    );
  });

  it("rejects aliases for one source in a single provider but unions across providers", () => {
    const shared = file("C:/repo/apps/shared/src/shared.ts", [1], [1], [[1]]);
    const alias = file("apps/shared/src/shared.ts", [0], [0], [[0]]);
    const otherFiles = [
      file("apps/web/src/web.ts", [1], [1], [[1]]),
      file("apps/mobile/src/mobile.ts", [1], [1], [[1]]),
    ];
    expect(() =>
      aggregateCoverageReports(
        [report("v8", [shared, alias]), report("istanbul", otherFiles)],
        digests,
      ),
    ).toThrow("repeats canonical source");
    const metrics = aggregateCoverageReports(
      [report("v8", [shared]), report("istanbul", [alias, ...otherFiles])],
      digests,
    );
    for (const metric of Object.values(metrics)) {
      expect(metric).toEqual({ covered: 3, total: 3, pct: 100 });
    }
  });

  it("keeps AP763 coverage evidence incomplete when an expected source is absent", () => {
    const v8 = report("v8", [
      file("apps/shared/src/shared.ts", [1], [1], [[1]]),
    ]);
    const istanbul = report("istanbul", [
      file("apps/web/src/web.ts", [1], [1], [[1]]),
    ]);
    // All observed counters are green but the mobile source is absent.
    // Actual critical scenario results remain a separate integration gate.
    expect(() => aggregateCoverageReports([v8, istanbul], digests)).toThrow(
      "omit expected sources",
    );
  });
});

describe("AP763 synthetic critical scenario evidence", () => {
  const revision = "fixture-revision";
  const required = ["fixture-a", "fixture-b"];
  const [first, second] = required.map((id) => ({
    id,
    revision,
    status: "PASS",
  }));
  const files = Object.keys(digests).map((path) =>
    file(path, [1], [1], [[1, 1]]),
  );
  const reports = [
    report("v8", files.slice(0, 2)),
    report("istanbul", files.slice(2)),
  ];
  const check = (results: (typeof first)[]) =>
    aggregateWithCriticalScenarios(reports, digests, {
      revision,
      required,
      results,
    });

  it("keeps all four metrics intact when each required result matches", () => {
    const metrics = check([second, first]);
    expect(metrics).toEqual(aggregateCoverageReports(reports, digests));
    expect(Object.values(metrics).map((metric) => metric.pct)).toEqual([
      100, 100, 100, 100,
    ]);
  });

  it("rejects incomplete, failed or stale evidence despite full synthetic coverage", () => {
    expect(() => check([first])).toThrow(
      "Missing critical scenarios: fixture-b",
    );
    for (const status of ["FAIL", "SKIPPED", "NO EJECUTADO"])
      expect(() => check([first, { ...second, status }])).toThrow(
        "current PASS",
      );
    expect(() => check([first, { ...second, revision: "old" }])).toThrow(
      "current PASS",
    );
    expect(() => check([first, second, second])).toThrow("duplicate");
    expect(() => check([first, { ...second, id: "other" }])).toThrow(
      "Unexpected",
    );
  });

  it("requires a distinct nonempty inventory for the exact source revision", () => {
    for (const ids of [[], [""], ["fixture-a", "fixture-a"]])
      expect(() =>
        aggregateWithCriticalScenarios(reports, digests, {
          revision,
          required: ids,
          results: [],
        }),
      ).toThrow("inventory");
    expect(() =>
      aggregateWithCriticalScenarios(reports, digests, {
        revision: "old",
        required,
        results: [first, second].map((item) => ({ ...item, revision: "old" })),
      }),
    ).toThrow("coverage revision");
  });
});

it("excludes ignored caches without losing ignored JavaScript application sources", () => {
  const temporary = mkdtempSync(join(tmpdir(), "agenda-coverage-snapshot-"));
  try {
    // The pre-push invocation must not redirect the synthetic Git repository
    // through variables inherited from the invoking worktree.
    const localGitVariables = execFileSync(
      "git",
      ["rev-parse", "--local-env-vars"],
      {
        encoding: "utf8",
      },
    );
    for (const name of localGitVariables.trim().split(/\r?\n/))
      vi.stubEnv(name, undefined);

    const app = join(temporary, "apps/web");
    const generated = join(app, "generated");
    mkdirSync(generated, { recursive: true });
    writeFileSync(join(temporary, ".gitignore"), "generated/\n");
    writeFileSync(join(app, "app.ts"), "export const app = true;\n");
    const hidden = join(app, ".fixture");
    mkdirSync(hidden);
    writeFileSync(join(hidden, "included.tsx"), "export const fixture = 1;\n");
    writeFileSync(join(generated, "cache.pyc"), "fake cache");
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", temporary, ...args], { stdio: "pipe" });
    git("init", "--quiet");
    git("add", ".gitignore", "apps/web");
    git(
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "--quiet",
      "-m",
      "synthetic snapshot",
    );

    const snapshot = createCoverageSnapshot(temporary);
    if (process.platform === "win32") {
      const alternateDriveCase =
        temporary[0].toLowerCase() + temporary.slice(1);
      expect(createCoverageSnapshot(alternateDriveCase)).toEqual(snapshot);
    }
    expect(() => createCoverageSnapshot(app)).toThrow(
      "Coverage root must be the repository root",
    );
    expect(Object.keys(snapshot.sourceDigests)).toEqual([
      "apps/web/.fixture/included.tsx",
      "apps/web/app.ts",
    ]);

    writeFileSync(
      join(generated, "compiled.js"),
      "export const ignored = true;",
    );
    expect(() => createCoverageSnapshot(temporary)).toThrow(
      "Ignored application paths prevent complete coverage inventory",
    );
  } finally {
    vi.unstubAllEnvs();
    rmSync(temporary, { recursive: true, force: true });
  }
}, 20_000);
