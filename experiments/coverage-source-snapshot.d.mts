export type CoverageSnapshot = {
  root: string;
  revision: string;
  sourceDigests: Record<string, string>;
};
export function createCoverageSnapshot(root: string): CoverageSnapshot;
export function verifyCoverageSnapshot(
  snapshot: CoverageSnapshot,
): CoverageSnapshot;
