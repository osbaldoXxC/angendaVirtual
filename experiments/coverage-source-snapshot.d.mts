export function createCoverageSnapshot(root: string): {
  root: string;
  revision: string;
  sourceDigests: Record<string, string>;
};
