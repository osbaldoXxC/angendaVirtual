export type IstanbulFileCoverage = {
  path: string;
  inputSourceMap?: unknown;
  statementMap: Record<string, { start: { line: number } }>;
  fnMap: Record<string, unknown>;
  branchMap: Record<string, { type: string; locations: unknown[] }>;
  s: Record<string, number>;
  f: Record<string, number>;
  b: Record<string, number[]>;
};
export type CoverageReport = {
  provider: "v8" | "istanbul";
  revision: string;
  root: string;
  sourceDigests: Record<string, string>;
  files: Record<string, IstanbulFileCoverage>;
};
export type CoverageMetric = { covered: number; total: number; pct: number };
export function validateFile(file: IstanbulFileCoverage): void;
export function aggregateCoverageReports(
  reports: CoverageReport[],
  expectedSourceDigests: Record<string, string>,
): Record<"statements" | "branches" | "functions" | "lines", CoverageMetric>;

export function aggregateApplicationCoverage(
  v8: CoverageReport,
  istanbul: CoverageReport,
  expectedSourceDigests: Record<string, string>,
): ReturnType<typeof aggregateCoverageReports>;

export function overlayEdgeCoverage(
  base: CoverageReport,
  edge: {
    provider: "v8" | "istanbul";
    revision: string;
    sourceDigests: Record<string, string>;
    bundles: { digest: string; files: Record<string, IstanbulFileCoverage> }[];
  },
  istanbul?: CoverageReport,
  readSource?: (source: string) => Uint8Array,
): {
  revision: string;
  edgeSources: number;
  baseline: ReturnType<typeof aggregateCoverageReports>;
  supplemented: ReturnType<typeof aggregateCoverageReports>;
};

export function aggregateWithCriticalScenarios(
  reports: CoverageReport[],
  expectedSourceDigests: Record<string, string>,
  evidence: {
    revision: string;
    required: readonly string[];
    results: readonly { id: string; revision: string; status: string }[];
  },
): ReturnType<typeof aggregateCoverageReports>;
