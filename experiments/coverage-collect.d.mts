import type { CoverageReport } from "./coverage-aggregate.mjs";
export function collectCoverageReport(
  root: string,
  provider: "v8" | "istanbul",
  measure: (directory: string) => void | Promise<void>,
): Promise<CoverageReport & { reportDigest: string }>;
