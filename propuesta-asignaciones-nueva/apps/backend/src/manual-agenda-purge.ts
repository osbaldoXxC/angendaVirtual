import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";

const retentionMs = 90 * 24 * 60 * 60 * 1000;
const maxRevision = 2_147_483_647;

const purgeTarget = z.strictObject({
  calendarId: z.uuid(),
  eventId: z.uuid(),
  revision: z.int32().positive(),
  mode: z.enum(["preview", "execute"]),
});

type PurgeTarget = z.infer<typeof purgeTarget>;

type PurgeDependencies = {
  prisma: PrismaClient;
  clock: () => Date;
  isWriteProtected: (tx: Prisma.TransactionClient) => Promise<boolean>;
  /**
   * Resolve an authorized operator from trusted context. Verify scope, holds and
   * recovery safeguards for this target using the provided transaction.
   */
  authorizePurge: (
    tx: Prisma.TransactionClient,
    target: Readonly<PurgeTarget & { ownerId: string; deletedAt: Date }>,
  ) => Promise<{ operatorId: string } | null>;
};

/** Internal capability for one explicitly scoped and revision-checked purge. */
export function createManualAgendaPurge({
  prisma,
  clock,
  isWriteProtected,
  authorizePurge,
}: PurgeDependencies) {
  return async (request: unknown) => {
    const parsed = purgeTarget.safeParse(request);
    if (!parsed.success) return { status: "invalid" } as const;

    const { calendarId, eventId, revision, mode } = parsed.data;
    // The purge audit occupies the next revision.
    if (revision === maxRevision) return { status: "not-eligible" } as const;

    return prisma.$transaction(async (tx) => {
      // Manual restoration locks the calendar before it reads or updates the event.
      const [calendar] = await tx.$queryRaw<Array<{ owner_id: string }>>`
        SELECT owner_id FROM calendars WHERE id = ${calendarId}::uuid FOR UPDATE
      `;
      if (!calendar) return { status: "not-eligible" } as const;

      const [event] = await tx.$queryRaw<Array<{ deleted_at: Date }>>`
        SELECT deleted_at FROM events
        WHERE id = ${eventId}::uuid AND calendar_id = ${calendarId}::uuid
          AND revision = ${revision} AND deleted_at IS NOT NULL
        FOR UPDATE
      `;
      if (!event) return { status: "not-eligible" } as const;

      const authorization = await authorizePurge(tx, {
        ...parsed.data,
        ownerId: calendar.owner_id,
        deletedAt: new Date(event.deleted_at),
      });
      if (
        !authorization ||
        !z.uuid().safeParse(authorization.operatorId).success
      ) {
        return { status: "not-eligible" } as const;
      }

      const writeProtected =
        mode === "preview" || (await isWriteProtected(tx)) === true;
      const occurredAt = clock();
      if (!(occurredAt.getTime() - event.deleted_at.getTime() >= retentionMs)) {
        return { status: "not-eligible" } as const;
      }
      if (mode === "preview") return { status: "eligible" } as const;
      if (!writeProtected) return { status: "write-unavailable" } as const;

      await tx.$executeRaw`DELETE FROM scheduled_reminders WHERE assignment_id IN
        (SELECT id FROM event_assignments WHERE event_id = ${eventId}::uuid AND calendar_id = ${calendarId}::uuid)`;
      await tx.$executeRaw`DELETE FROM reminder_recipients WHERE event_id = ${eventId}::uuid AND calendar_id = ${calendarId}::uuid`;
      await tx.$executeRaw`DELETE FROM event_change_requests WHERE event_id = ${eventId}::uuid AND calendar_id = ${calendarId}::uuid`;
      await tx.$executeRaw`DELETE FROM collaboration_notices WHERE event_id = ${eventId}::uuid`;
      await tx.$executeRaw`DELETE FROM event_acknowledgements WHERE assignment_id IN
        (SELECT id FROM event_assignments WHERE event_id = ${eventId}::uuid AND calendar_id = ${calendarId}::uuid)`;

      await tx.$executeRaw`DELETE FROM event_assignments
        WHERE event_id = ${eventId}::uuid AND calendar_id = ${calendarId}::uuid`;

      await tx.eventCategory.deleteMany({ where: { eventId } });
      await tx.$executeRaw`DELETE FROM event_history_access WHERE event_id = ${eventId}::uuid`;
      await tx.eventRevisionSnapshot.deleteMany({ where: { eventId } });
      await tx.event.delete({ where: { id: eventId, calendarId, revision } });
      await tx.eventChange.create({
        data: {
          eventId,
          revision: revision + 1,
          actorId: authorization.operatorId,
          operation: "PURGED",
          occurredAt,
        },
      });
      return { status: "purged" } as const;
    });
  };
}
