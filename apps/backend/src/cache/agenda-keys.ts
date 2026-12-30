import { createHash } from "node:crypto";

export type AuthorizedAgendaScope = Readonly<{
  actorId: string;
  sessionId: string;
  ownerId: string;
  calendarId: string;
  permissionsRevision: bigint;
  link: Readonly<{ id: string; revision: bigint }> | null;
  representation: string;
  representationVersion: string;
  dataRevision: bigint;
  /** Canonical range, filters and pagination for this representation. */
  queryKey: string;
}>;

export function createAgendaCacheKey(scope: AuthorizedAgendaScope): string {
  const identity = JSON.stringify([
    scope.actorId,
    scope.sessionId,
    scope.ownerId,
    scope.calendarId,
    scope.permissionsRevision.toString(),
    scope.link ? [scope.link.id, scope.link.revision.toString()] : null,
    scope.representation,
    scope.representationVersion,
    scope.dataRevision.toString(),
    scope.queryKey,
  ]);
  return "agenda:v1:" + createHash("sha256").update(identity).digest("hex");
}
