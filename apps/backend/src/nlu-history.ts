const MESSAGE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export type HistoryScope = Readonly<{ actorId: string; ownerId: string }>;

type HistoryRow = Readonly<{
  actorId: string;
  ownerId: string;
  conversationId: string;
  createdAt: Date;
  deletedAt: Date | null;
}>;

/**
 * Apply the retention and ownership predicate before exposing conversation data.
 * The caller supplies the authenticated current scope and a server timestamp.
 * Storage must also filter by that scope before retrieving private rows.
 */
export function isHistoryMessageVisible(
  row: HistoryRow,
  scope: HistoryScope,
  conversationId: string,
  now: Date,
): boolean {
  const age = now.getTime() - row.createdAt.getTime();
  return (
    row.actorId === scope.actorId &&
    row.ownerId === scope.ownerId &&
    row.conversationId === conversationId &&
    row.deletedAt === null &&
    age >= 0 &&
    age < MESSAGE_RETENTION_MS
  );
}
