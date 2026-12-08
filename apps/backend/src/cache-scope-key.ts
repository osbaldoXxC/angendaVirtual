import { createHash } from "node:crypto";

/** Internal partitioning only. A key never proves authorization or freshness. */
export interface CacheScope {
  sessionId: string;
  actorId: string;
  ownerId: string;
  representation: string;
  parameters: string;
  revision: string;
}

/** Values must come from the current server context, not untrusted client claims. */
export function cacheScopeKey(scope: CacheScope): string {
  const values = [
    scope.sessionId,
    scope.actorId,
    scope.ownerId,
    scope.representation,
    scope.parameters,
    scope.revision,
  ];
  if (values.some((value) => typeof value !== "string" || value.length === 0)) {
    throw new TypeError("Cache scope requires nonempty strings");
  }
  const digest = createHash("sha256").update(JSON.stringify(values)).digest("hex");
  return `a07:scope:v1:${digest}`;
}
