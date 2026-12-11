import { acknowledgeAssignment, readOwnAssignment, AcknowledgementSessionExpired } from "./event-acknowledgement.js";
import {
  withExperimentalJournalGuard,
  type ExperimentalJournalOptions,
} from "./durable-experimental-closure.js";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { cacheScopeKey } from "./cache-scope-key.js";

const civilDate = z.iso.date().refine((value) => !value.startsWith("0000"));
const instant = z.iso
  .datetime({ offset: true, precision: 3 })
  .or(z.iso.datetime({ offset: true, precision: 0 }));
const text = z
  .string()
  .refine((value) => value.trim().length > 0 && !value.includes("\0"));
const optionalPrivateText = text.nullable().optional();

const eventFields = {
  title: text,
  reason: text,
  location: text,
  personName: optionalPrivateText,
  caseReference: optionalPrivateText,
  address: text.optional(),
  civilDate,
  timeZone: text,
  visibility: z.enum(["PRIVATE", "SHARED"]),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
  modality: z
    .enum(["IN_PERSON", "VIRTUAL", "PHONE", "CUSTOM"])
    .default("IN_PERSON"),
  customModalityId: z.uuid().optional(),
  categoryIds: z
    .array(z.uuid())
    .max(10)
    .refine((ids) => new Set(ids).size === ids.length)
    .optional(),
};

const eventInput = z.discriminatedUnion("timeKind", [
  z.strictObject({
    ...eventFields,
    timeKind: z.literal("TIMED"),
    startsAt: instant,
    endsAt: instant.optional(),
  }),
  z.strictObject({
    ...eventFields,
    timeKind: z.literal("DATE_ONLY"),
    civilEndExclusive: civilDate.optional(),
  }),
  z.strictObject({
    ...eventFields,
    timeKind: z.literal("ALL_DAY"),
    civilEndExclusive: civilDate.optional(),
    allDayBusy: z.boolean().default(true),
  }),
]);

const target = z.uuid();
const mutationTarget = z.strictObject({
  eventId: target,
  revision: z.int32().positive(),
});
const pageNumber = z
  .union([
    z.number().int(),
    z
      .string()
      .regex(/^[1-9][0-9]*$/)
      .transform(Number),
  ])
  .pipe(z.number().int().safe().positive());
const paginationInput = z.strictObject({
  page: pageNumber.default(1),
  pageSize: pageNumber.pipe(z.number().max(100)).default(25),
});
const availabilityInput = paginationInput.extend({
  start: instant,
  end: instant,
});
const searchInput = z.strictObject({
  text: text.optional(),
  title: text.optional(),
  reason: text.optional(),
  location: text.optional(),
  personName: text.optional(),
  caseReference: text.optional(),
  date: civilDate.optional(),
  fromDate: civilDate.optional(),
  toDate: civilDate.optional(),
  priority: eventFields.priority.unwrap().optional(),
  category: z.uuid().optional(),
  customModality: z.uuid().optional(),
  page: pageNumber.default(1),
  pageSize: pageNumber.pipe(z.number().max(100)).default(25),
});

function normalizedSearch(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/gu, " ")
    .replace(/[\\%_]/g, "\\$&");
}

function matchesSearch(column: Prisma.Sql, value: string) {
  const pattern = `%${normalizedSearch(value)}%`;
  return Prisma.sql`trim(regexp_replace(regexp_replace(lower(normalize(${column}, NFD)), '[̀-ͯ]', '', 'g'), '[[:space:]]+', ' ', 'g')) LIKE ${pattern} ESCAPE E'\\\\'`;
}
const retentionMs = 90 * 24 * 60 * 60 * 1000;
// These transitions require transactional assignment and reminder authorities
// that are not integrated yet. Do not infer their absence from missing models.
function lifecycleEffectsUnavailable(kind: string): boolean {
  return ["COMPLETED", "CANCELLED", "DELETED", "RESTORED"].includes(kind);
}
class CategorySessionExpiredError extends Error {}
class PrivatizationChangedError extends Error {}
const privatizationEffectsSchema = z.strictObject({
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  assignments: z.int().nonnegative(),
  requests: z.int().nonnegative(),
  reminders: z.int().nonnegative(),
});
const eventProjection = {
  id: true,
  calendarId: true,
  title: true,
  reason: true,
  location: true,
  personName: true,
  caseReference: true,
  address: true,
  timeKind: true,
  civilDate: true,
  civilEndExclusive: true,
  timeZone: true,
  startsAt: true,
  endsAt: true,
  allDayBusy: true,
  visibility: true,
  priority: true,
  modality: true,
  customModalityId: true,
  customModalityName: true,
  revision: true,
  cancelledAt: true,
  deletedAt: true,
  completedAt: true,
  completedById: true,
} satisfies Prisma.EventSelect;

type CalendarAccess = {
  ownerId: string;
  linkId: string | null;
  linkRevision: number | null;
};

type Dependencies = {
  prisma: PrismaClient;
  journal?: ExperimentalJournalOptions;
  clock: () => Date;
  isWriteProtected: (transaction: Prisma.TransactionClient) => Promise<boolean>;
  conflictConfirmationKey: Uint8Array;
  assignmentEffects?: {
    // Authority must be backed by the actual revocation and reminder implementations.
    prepare: (tx: Prisma.TransactionClient, scope: { calendarId: string; eventId: string; ownerId: string; assigneeId: string; assignmentId: string; revision: number }) => Promise<void>;
  };
  privatizationEffects?: {
    inspect: (
      tx: Prisma.TransactionClient,
      scope: { calendarId: string; eventId: string },
    ) => Promise<z.infer<typeof privatizationEffectsSchema> | null>;
    revoke: (
      tx: Prisma.TransactionClient,
      scope: { calendarId: string; eventId: string },
      fingerprint: string,
    ) => Promise<boolean>;
  };
};

async function lockCalendarAccess(
  tx: Prisma.TransactionClient,
  calendarId: string,
  actorId: string,
): Promise<CalendarAccess | null> {
  const [calendar] = await tx.$queryRaw<Array<{ owner_id: string }>>`
    SELECT owner_id FROM calendars
    WHERE id = ${calendarId}::uuid AND (
      owner_id = ${actorId}::uuid OR EXISTS (
        SELECT 1 FROM owner_assistant_links
        WHERE owner_id = calendars.owner_id AND assistant_id = ${actorId}::uuid
          AND status = 'ACTIVE'
      )
    )
    FOR UPDATE
  `;
  if (!calendar) return null;
  if (calendar.owner_id === actorId) {
    return { ownerId: actorId, linkId: null, linkRevision: null };
  }

  const [link] = await tx.$queryRaw<Array<{ id: string; revision: number }>>`
    SELECT id, revision FROM owner_assistant_links
    WHERE owner_id = ${calendar.owner_id}::uuid AND assistant_id = ${actorId}::uuid
      AND status = 'ACTIVE'
    FOR SHARE
  `;
  return link
    ? {
        ownerId: calendar.owner_id,
        linkId: link.id,
        linkRevision: link.revision,
      }
    : null;
}

function snapshotCategoryNames(
  categories: Array<{
    categoryId: string;
    nameAtRevision: string | null;
    catalogRevisionAtRevision: number | null;
  }>,
) {
  if (
    categories.some(
      (category) =>
        category.nameAtRevision === null ||
        category.catalogRevisionAtRevision === null,
    )
  )
    return null;
  return categories.map((category) => ({
    id: category.categoryId,
    name: category.nameAtRevision,
    revision: category.catalogRevisionAtRevision,
  }));
}

function localTimestamp(value: string) {
  return value.replace(/(?:Z|[+-][0-9]{2}:[0-9]{2})$/, "");
}

async function resolveEventTime(
  tx: Prisma.TransactionClient,
  input: z.infer<typeof eventInput>,
) {
  const start = input.timeKind === "TIMED" ? new Date(input.startsAt) : null;
  const end =
    input.timeKind === "TIMED" && input.endsAt ? new Date(input.endsAt) : null;
  const civilEnd =
    input.timeKind === "TIMED" ? undefined : input.civilEndExclusive;
  if (
    (end && start && end <= start) ||
    (civilEnd && civilEnd <= input.civilDate)
  )
    return null;

  const [zone] = await tx.$queryRaw<
    Array<{
      valid_start: boolean;
      valid_end: boolean;
      day_start: Date;
      day_end: Date;
    }>
  >`
    SELECT
      (${start}::timestamptz AT TIME ZONE name)::date = ${input.civilDate}::date
        AND (${start}::timestamptz AT TIME ZONE name) = ${input.timeKind === "TIMED" ? localTimestamp(input.startsAt) : null}::timestamp AS valid_start,
      (${end}::timestamptz AT TIME ZONE name) = ${input.timeKind === "TIMED" && input.endsAt ? localTimestamp(input.endsAt) : null}::timestamp AS valid_end,
      ${input.civilDate}::date::timestamp AT TIME ZONE name AS day_start,
      COALESCE(${civilEnd ?? null}::date, ${input.civilDate}::date + 1)::timestamp AT TIME ZONE name AS day_end
    FROM pg_timezone_names WHERE name = ${input.timeZone}
  `;
  if (!zone || (start && !zone.valid_start) || (end && !zone.valid_end))
    return null;
  if (input.timeKind === "ALL_DAY" && zone.day_end <= zone.day_start)
    return null;

  return {
    startsAt: start,
    endsAt: end,
    civilEndExclusive: civilEnd ? new Date(civilEnd) : null,
    allDayBusy: input.timeKind === "ALL_DAY" ? input.allDayBusy : null,
    busyStart:
      input.timeKind === "ALL_DAY" && input.allDayBusy ? zone.day_start : start,
    busyEnd:
      input.timeKind === "ALL_DAY" && input.allDayBusy ? zone.day_end : end,
  };
}

async function findConflicts(
  tx: Prisma.TransactionClient,
  calendarId: string,
  start: Date,
  end: Date | null,
  excludeEventId: string | null,
) {
  return tx.$queryRaw<
    Array<{ id: string; revision: number; start: Date; end: Date | null }>
  >`
    WITH slots AS (
      SELECT id, revision,
        CASE WHEN time_kind = 'ALL_DAY' THEN civil_date::timestamp AT TIME ZONE time_zone ELSE starts_at END AS start,
        CASE WHEN time_kind = 'ALL_DAY' THEN
          COALESCE(civil_end_exclusive, civil_date + 1)::timestamp AT TIME ZONE time_zone
          ELSE ends_at END AS "end"
      FROM events WHERE calendar_id = ${calendarId}::uuid
        AND deleted_at IS NULL AND cancelled_at IS NULL
        AND id IS DISTINCT FROM ${excludeEventId}::uuid
        AND (time_kind = 'TIMED' OR (time_kind = 'ALL_DAY' AND all_day_busy))
    )
    SELECT id, revision, start, "end" FROM slots
    WHERE start = ${start}
       OR (start < ${start} AND "end" > ${start})
       OR (start > ${start} AND start < ${end}::timestamptz)
    ORDER BY id
  `;
}

/** Backend agenda entry points. Only an authenticated session can act. */
async function isPastEvent(
  tx: Prisma.TransactionClient,
  calendarId: string,
  eventId: string,
  now: Date,
) {
  const [state] = await tx.$queryRaw<Array<{ past: boolean }>>`
    SELECT CASE
      WHEN time_kind = 'TIMED' AND ends_at IS NOT NULL
        THEN ends_at <= ${now}::timestamptz
      WHEN time_kind = 'ALL_DAY' AND civil_end_exclusive IS NOT NULL
        THEN (${now}::timestamptz AT TIME ZONE time_zone)::date >= civil_end_exclusive
      ELSE (${now}::timestamptz AT TIME ZONE time_zone)::date > civil_date
    END AS past
    FROM events WHERE id = ${eventId}::uuid AND calendar_id = ${calendarId}::uuid
  `;
  return state?.past === true;
}

export function createManualAgendaService({
  prisma,
  journal,
  clock,
  isWriteProtected,
  conflictConfirmationKey,
  privatizationEffects,
  assignmentEffects,
}: Dependencies) {
  async function guardedTransaction<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    if (!journal || journal.prisma !== prisma)
      throw new Error("Journal authority unavailable");
    let workFailed = false;
    let workError: unknown;
    const result = await withExperimentalJournalGuard({
      ...journal,
      work: async (tx) => {
        try {
          return await work(tx);
        } catch (error) {
          workFailed = true;
          workError = error;
          throw error;
        }
      },
    });
    if (workFailed) throw workError;
    if (result.status !== "ok") throw new Error("Journal unavailable");
    return result.value;
  }
  async function resolveModality(
    tx: Prisma.TransactionClient,
    calendarId: string,
    input: z.infer<typeof eventInput>,
    previous?: {
      customModalityId: string | null;
      customModalityName: string | null;
    },
  ) {
    if (input.modality !== "CUSTOM")
      return input.customModalityId ? null : { id: null, name: null };
    if (!input.customModalityId) return null;
    if (
      previous?.customModalityId === input.customModalityId &&
      previous.customModalityName
    )
      return {
        id: previous.customModalityId,
        name: previous.customModalityName,
      };
    const entry = await tx.agendaCatalogEntry.findFirst({
      where: {
        id: input.customModalityId,
        calendarId,
        kind: "MODALITY",
        retiredAt: null,
      },
      select: { id: true, name: true },
    });
    return entry;
  }
  async function currentModalityName(
    tx: Prisma.TransactionClient,
    calendarId: string,
    event: {
      customModalityId: string | null;
      customModalityName: string | null;
    },
  ) {
    if (!event.customModalityId) return event.customModalityName;
    const current = await tx.agendaCatalogEntry.findFirst({
      where: {
        id: event.customModalityId,
        calendarId,
        kind: "MODALITY",
        retiredAt: null,
      },
      select: { name: true },
    });
    return current?.name ?? event.customModalityName;
  }
  async function readEvents(
    accessToken: unknown,
    calendarId: string,
    query: unknown,
    eventId?: string,
  ) {
    const search = searchInput.safeParse(query);
    if (
      !target.safeParse(calendarId).success ||
      !search.success ||
      (search.success && ((!!search.data.fromDate !== !!search.data.toDate) ||
        (!!search.data.date && !!search.data.fromDate) ||
        (!!search.data.fromDate && !!search.data.toDate && search.data.fromDate > search.data.toDate))) ||
      (eventId !== undefined && !target.safeParse(eventId).success)
    )
      return { status: "invalid" } as const;

    const {
      text: term,
      title,
      reason,
      location,
      personName,
      caseReference,
      date,
      fromDate,
      toDate,
      priority,
      category,
      customModality,
      page,
      pageSize,
    } = search.data;
    const offset = (page - 1) * pageSize;
    if (!Number.isSafeInteger(offset) || offset > 2_147_483_647)
      return { status: "invalid" } as const;

    return guardedTransaction(async (tx) => {
      const session = await authenticateAccessToken(tx, accessToken, clock);
      if (!session) return { status: "unauthorized" } as const;

      const access = await lockCalendarAccess(tx, calendarId, session.userId);
      if (!(await authenticateAccessToken(tx, accessToken, clock))) {
        return { status: "unauthorized" } as const;
      }
      if (!access) return { status: "not-found" } as const;

      const filters: Prisma.Sql[] = [
        Prisma.sql`calendar_id = ${calendarId}::uuid`,
        Prisma.sql`deleted_at IS NULL`,
      ];
      if (eventId) filters.push(Prisma.sql`id = ${eventId}::uuid`);
      if (access.linkId) filters.push(Prisma.sql`visibility = 'SHARED'`);
      if (date) filters.push(Prisma.sql`civil_date = ${date}::date`);
      if (fromDate && toDate) {
        filters.push(Prisma.sql`civil_date >= ${fromDate}::date AND civil_date <= ${toDate}::date`);
      }
      if (priority) filters.push(Prisma.sql`priority::text = ${priority}`);
      if (category)
        filters.push(
          Prisma.sql`EXISTS (SELECT 1 FROM event_categories ec WHERE ec.event_id = events.id AND ec.category_id = ${category}::uuid)`,
        );
      if (customModality)
        filters.push(Prisma.sql`custom_modality_id = ${customModality}::uuid`);
      if (title) filters.push(matchesSearch(Prisma.sql`title`, title));
      if (reason) filters.push(matchesSearch(Prisma.sql`reason`, reason));
      if (location) filters.push(matchesSearch(Prisma.sql`location`, location));
      if (personName)
        filters.push(matchesSearch(Prisma.sql`person_name`, personName));
      if (caseReference)
        filters.push(matchesSearch(Prisma.sql`case_reference`, caseReference));
      if (term) {
        filters.push(
          Prisma.sql`(${Prisma.join(
            [
              ...[
                "title",
                "reason",
                "location",
                "person_name",
                "case_reference",
              ].map((column) => matchesSearch(Prisma.raw(column), term)),
              Prisma.sql`EXISTS (
                SELECT 1 FROM event_categories ec
                JOIN agenda_catalog_entries cat ON cat.id = ec.category_id
                WHERE ec.event_id = events.id AND ${matchesSearch(Prisma.sql`cat.name`, term)}
              )`,
            ],
            " OR ",
          )})`,
        );
      }
      const events = await tx.$queryRaw<
        Array<Prisma.EventGetPayload<{ select: typeof eventProjection }>>
      >`
        SELECT id, calendar_id AS "calendarId", title, reason, location, address,
          person_name AS "personName", case_reference AS "caseReference",
          time_kind AS "timeKind", civil_date AS "civilDate",
          civil_end_exclusive AS "civilEndExclusive", time_zone AS "timeZone",
          starts_at AS "startsAt", ends_at AS "endsAt", all_day_busy AS "allDayBusy",
          visibility, priority, modality, custom_modality_id AS "customModalityId",
          COALESCE(
            (SELECT cat.name FROM agenda_catalog_entries cat
             WHERE cat.id = events.custom_modality_id
               AND cat.calendar_id = events.calendar_id
               AND cat.kind = 'MODALITY' AND cat.retired_at IS NULL),
            custom_modality_name
          ) AS "customModalityName", revision,
          cancelled_at AS "cancelledAt", deleted_at AS "deletedAt",
          completed_at AS "completedAt", completed_by_id AS "completedById",
          ARRAY(SELECT ec.category_id FROM event_categories ec WHERE ec.event_id = events.id ORDER BY ec.category_id) AS "categoryIds"
        FROM events
        WHERE ${Prisma.join(filters, " AND ")}
        ORDER BY civil_date ASC, starts_at ASC, id ASC
        LIMIT ${pageSize} OFFSET ${offset}
      `;
      if (!(await authenticateAccessToken(tx, accessToken, clock))) {
        return { status: "unauthorized" } as const;
      }
      const etag = `"${cacheScopeKey({
        sessionId: session.sessionId,
        actorId: session.userId,
        ownerId: access.ownerId,
        representation: eventId ? "event:v1" : "events-search:v1",
        parameters: JSON.stringify([
          calendarId.toLowerCase(),
          eventId?.toLowerCase() ?? null,
          search.data,
          access.linkId,
          access.linkRevision,
        ]),
        revision: JSON.stringify({ events }),
      })}"`;
      return { status: "ok", events, etag } as const;
    });
  }

  type Operation =
    | {
        kind: "EDITED" | "HISTORICAL_CORRECTED";
        body: unknown;
        confirmation?: string;
      }
    | { kind: "RESTORED"; confirmation?: string }
    | { kind: "CANCELLED" | "DELETED" | "COMPLETED" };

  async function changeEvent(
    accessToken: unknown,
    calendarId: string,
    mutation: unknown,
    operation: Operation,
  ) {
    const parsed = mutationTarget.safeParse(mutation);
    const edited =
      operation.kind === "EDITED" || operation.kind === "HISTORICAL_CORRECTED"
        ? eventInput.safeParse(operation.body)
        : undefined;
    if (
      !target.safeParse(calendarId).success ||
      !parsed.success ||
      (edited &&
        (!edited.success ||
          (edited.data.modality === "IN_PERSON" && !edited.data.address) ||
          (operation.kind === "EDITED" &&
            edited.data.categoryIds !== undefined)))
    ) {
      return { status: "invalid" } as const;
    }

    const { eventId, revision } = parsed.data;
    return guardedTransaction(async (tx) => {
        const session = await authenticateAccessToken(tx, accessToken, clock);
        if (!session) return { status: "unauthorized" } as const;

        const [owned] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM calendars
        WHERE id = ${calendarId}::uuid AND owner_id = ${session.userId}::uuid
        FOR UPDATE
      `;
        if (!(await authenticateAccessToken(tx, accessToken, clock))) {
          return { status: "unauthorized" } as const;
        }
        if (!owned) return { status: "not-found" } as const;

        const previous = await tx.event.findUnique({
          where: { id: eventId, calendarId },
          select: eventProjection,
        });
        if (!(await authenticateAccessToken(tx, accessToken, clock))) {
          return { status: "unauthorized" } as const;
        }
        if (!previous) return { status: "not-found" } as const;
        if (lifecycleEffectsUnavailable(operation.kind))
          return { status: "write-unavailable" } as const;
        if (previous.completedAt && operation.kind === "COMPLETED") {
          const customModalityName = await currentModalityName(
            tx,
            calendarId,
            previous,
          );
          if (!(await authenticateAccessToken(tx, accessToken, clock)))
            return { status: "unauthorized" } as const;
          return {
            status: "ok",
            event: { ...previous, customModalityName },
          } as const;
        }
        if (previous.revision !== revision)
          return { status: "stale-revision" } as const;
        const now = clock();
        if (previous.completedAt && operation.kind !== "HISTORICAL_CORRECTED") {
          return { status: "invalid-state" } as const;
        }
        if (
          !previous.completedAt &&
          (operation.kind === "EDITED" ||
            operation.kind === "HISTORICAL_CORRECTED")
        ) {
          const past = await isPastEvent(tx, calendarId, eventId, now);
          if (!(await authenticateAccessToken(tx, accessToken, clock)))
            return { status: "unauthorized" } as const;
          if (past !== (operation.kind === "HISTORICAL_CORRECTED"))
            return { status: "invalid-state" } as const;
        }
        if (operation.kind === "RESTORED") {
          if (
            !previous.deletedAt ||
            now.getTime() - previous.deletedAt.getTime() >= retentionMs
          ) {
            return { status: "not-restorable" } as const;
          }
        } else if (
          previous.deletedAt ||
          (previous.cancelledAt && operation.kind !== "DELETED")
        ) {
          return { status: "invalid-state" } as const;
        }

        let data: Prisma.EventUncheckedUpdateInput;
        switch (operation.kind) {
          case "COMPLETED":
            data = { completedAt: now, completedById: session.userId };
            break;
          case "CANCELLED":
            data = { cancelledAt: now };
            break;
          case "DELETED":
            data = { deletedAt: now };
            break;
          case "EDITED":
          case "HISTORICAL_CORRECTED":
          case "RESTORED": {
            const input = edited?.data;
            if (input) {
              if (
                operation.kind === "HISTORICAL_CORRECTED" &&
                input.visibility !== previous.visibility
              )
                return { status: "invalid-state" } as const;
              if (
                previous.visibility === "SHARED" &&
                input.visibility === "PRIVATE"
              ) {
                return { status: "privatization-required" } as const;
              }
              const customModality = await resolveModality(
                tx,
                calendarId,
                input,
                previous,
              );
              if (!customModality) return { status: "invalid" } as const;
              const time = await resolveEventTime(tx, input);
              if (!time) return { status: "invalid" } as const;
              const confirmation =
                operation.kind === "EDITED"
                  ? await checkConflicts(
                      tx,
                      accessToken,
                      session.sessionId,
                      calendarId,
                      [operation.kind, eventId, revision, input],
                      eventId,
                      time.busyStart,
                      time.busyEnd,
                      operation.confirmation,
                    )
                  : null;
              if (confirmation) return confirmation;
              data = {
                title: input.title,
                reason: input.reason,
                location: input.location,
                personName:
                  input.personName === undefined
                    ? previous.personName
                    : input.personName,
                caseReference:
                  input.caseReference === undefined
                    ? previous.caseReference
                    : input.caseReference,
                address: input.address ?? null,
                timeKind: input.timeKind,
                civilDate: new Date(input.civilDate),
                timeZone: input.timeZone,
                visibility: input.visibility,
                priority: input.priority,
                modality: input.modality,
                customModalityId: customModality.id,
                customModalityKind: customModality.id ? "MODALITY" : null,
                customModalityName: customModality.name,
                startsAt: time.startsAt,
                endsAt: time.endsAt,
                civilEndExclusive: time.civilEndExclusive,
                allDayBusy: time.allDayBusy,
              };
            } else {
              if (!previous.cancelledAt) {
                const [slot] = await tx.$queryRaw<
                  Array<{ start: Date | null; end: Date | null }>
                >`
                SELECT
                  CASE WHEN time_kind = 'ALL_DAY' AND all_day_busy THEN civil_date::timestamp AT TIME ZONE time_zone ELSE starts_at END AS start,
                  CASE WHEN time_kind = 'ALL_DAY' AND all_day_busy THEN
                    COALESCE(civil_end_exclusive, civil_date + 1)::timestamp AT TIME ZONE time_zone
                    ELSE ends_at END AS "end"
                FROM events WHERE id = ${eventId}::uuid AND calendar_id = ${calendarId}::uuid
              `;
                const confirmation = await checkConflicts(
                  tx,
                  accessToken,
                  session.sessionId,
                  calendarId,
                  [operation.kind, eventId, revision],
                  eventId,
                  slot.start,
                  slot.end,
                  operation.confirmation,
                );
                if (confirmation) return confirmation;
              }
              data = { deletedAt: null };
            }
            break;
          }
        }

        const categoryIds =
          operation.kind === "HISTORICAL_CORRECTED" && edited?.success
            ? edited.data.categoryIds
            : undefined;
        const capturesSnapshot =
          operation.kind === "EDITED" ||
          operation.kind === "HISTORICAL_CORRECTED";
        const previousCategories = capturesSnapshot
          ? await tx.eventCategory.findMany({
              where: { eventId },
              select: {
                categoryId: true,
                nameAtRevision: true,
                catalogRevisionAtRevision: true,
              },
              orderBy: { categoryId: "asc" },
            })
          : [];
        const previousCategoryIds = previousCategories.map(
          ({ categoryId }) => categoryId,
        );
        const addedCategoryIds =
          categoryIds?.filter((id) => !previousCategoryIds.includes(id)) ?? [];
        if (addedCategoryIds.length) {
          const validCount = await tx.agendaCatalogEntry.count({
            where: {
              id: { in: addedCategoryIds },
              calendarId,
              kind: "CATEGORY",
              retiredAt: null,
            },
          });
          if (validCount !== addedCategoryIds.length)
            return { status: "invalid" } as const;
        }
        const writeProtected = await isWriteProtected(tx);
        if (!(await authenticateAccessToken(tx, accessToken, clock))) {
          return { status: "unauthorized" } as const;
        }
        if (!writeProtected) return { status: "write-unavailable" } as const;
        const occurredAt = clock();
        if (
          operation.kind === "RESTORED" &&
          previous.deletedAt &&
          occurredAt.getTime() - previous.deletedAt.getTime() >= retentionMs
        ) {
          return { status: "not-restorable" } as const;
        }
        if (operation.kind === "DELETED") data.deletedAt = occurredAt;
        if (operation.kind === "CANCELLED") data.cancelledAt = occurredAt;
        if (operation.kind === "COMPLETED") data.completedAt = occurredAt;
        const event = await tx.event.update({
          where: { id: eventId, calendarId, revision },
          data: { ...data, revision: { increment: 1 } },
          select: eventProjection,
        });
        await tx.eventChange.create({
          data: {
            eventId,
            revision: event.revision,
            operation: operation.kind,
            actorId: session.userId,
            occurredAt,
          },
        });
        if (capturesSnapshot) {
          await tx.eventRevisionSnapshot.create({
            data: {
              eventId,
              revision: previous.revision,
              content: {
                ...previous,
                categoryIds: previousCategoryIds,
                categoryNames: snapshotCategoryNames(previousCategories),
                civilDate: previous.civilDate.toISOString(),
                civilEndExclusive:
                  previous.civilEndExclusive?.toISOString() ?? null,
                startsAt: previous.startsAt?.toISOString() ?? null,
                endsAt: previous.endsAt?.toISOString() ?? null,
                deletedAt: previous.deletedAt?.toISOString() ?? null,
                cancelledAt: previous.cancelledAt?.toISOString() ?? null,
                completedAt: previous.completedAt?.toISOString() ?? null,
              },
            },
          });
        }
        if (categoryIds !== undefined) {
          const removedCategoryIds = previousCategoryIds.filter(
            (id) => !categoryIds.includes(id),
          );
          if (removedCategoryIds.length) {
            await tx.eventCategory.deleteMany({
              where: {
                eventId,
                calendarId,
                categoryId: { in: removedCategoryIds },
              },
            });
          }
          if (addedCategoryIds.length) {
            await tx.eventCategory.createMany({
              data: addedCategoryIds.map((categoryId) => ({
                eventId,
                calendarId,
                categoryId,
              })),
            });
          }
        }
        const customModalityName = await currentModalityName(
          tx,
          calendarId,
          event,
        );
        if (!(await authenticateAccessToken(tx, accessToken, clock)))
          throw new CategorySessionExpiredError();
        return {
          status: "ok",
          event: {
            ...event,
            customModalityName,
            ...(categoryIds !== undefined && { categoryIds }),
          },
        } as const;
      })
      .catch((error: unknown) => {
        if (error instanceof CategorySessionExpiredError)
          return { status: "unauthorized" } as const;
        throw error;
      });
  }

  async function checkConflicts(
    tx: Prisma.TransactionClient,
    token: unknown,
    sessionId: string,
    calendarId: string,
    operation: unknown,
    excludeEventId: string | null,
    start: Date | null,
    end: Date | null,
    confirmation?: string,
  ) {
    const conflicts = start
      ? await findConflicts(tx, calendarId, start, end, excludeEventId)
      : [];
    const expected = conflicts.length
      ? createHmac("sha256", conflictConfirmationKey)
          .update(JSON.stringify([sessionId, calendarId, operation, conflicts]))
          .digest("base64url")
      : undefined;
    if (!(await authenticateAccessToken(tx, token, clock))) {
      return { status: "unauthorized" } as const;
    }
    if (confirmation === expected) return null;
    if (expected === undefined) {
      return { status: "conflict-changed" } as const;
    }
    return {
      status: "conflict",
      confirmation: expected,
      occupied: conflicts.map(({ start, end }) => ({ start, end })),
    } as const;
  }

  async function privatize(
    accessToken: unknown,
    calendarId: string,
    mutation: unknown,
    confirmation?: string,
  ) {
    const targetData = mutationTarget.safeParse(mutation);
    if (
      !target.safeParse(calendarId).success ||
      !targetData.success ||
      (confirmation !== undefined && !/^[A-Za-z0-9_-]{43}$/.test(confirmation))
    )
      return { status: "invalid" } as const;
    const { eventId, revision } = targetData.data;
    try {
      return await guardedTransaction(async (tx) => {
        const session = await authenticateAccessToken(tx, accessToken, clock);
        if (!session) return { status: "unauthorized" } as const;
        const [owned] = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM calendars WHERE id = ${calendarId}::uuid
          AND owner_id = ${session.userId}::uuid FOR UPDATE
        `;
        if (!(await authenticateAccessToken(tx, accessToken, clock)))
          return { status: "unauthorized" } as const;
        if (!owned) return { status: "not-found" } as const;
        const previous = await tx.event.findFirst({
          where: { id: eventId, calendarId },
          select: eventProjection,
        });
        if (!(await authenticateAccessToken(tx, accessToken, clock)))
          return { status: "unauthorized" } as const;
        if (!previous) return { status: "not-found" } as const;
        if (previous.revision !== revision)
          return { status: "stale-revision" } as const;
        if (
          previous.visibility !== "SHARED" ||
          previous.deletedAt ||
          previous.cancelledAt ||
          previous.completedAt
        )
          return { status: "invalid-state" } as const;
        if (!privatizationEffects)
          return { status: "write-unavailable" } as const;
        const scope = { calendarId, eventId };
        const parsed = privatizationEffectsSchema.safeParse(
          await privatizationEffects.inspect(tx, scope),
        );
        if (!(await authenticateAccessToken(tx, accessToken, clock)))
          return { status: "unauthorized" } as const;
        if (!parsed.success) return { status: "write-unavailable" } as const;
        const effects = parsed.data;
        const expected = createHmac("sha256", conflictConfirmationKey)
          .update(
            JSON.stringify([
              "privatization",
              session.sessionId,
              calendarId,
              eventId,
              revision,
              effects,
            ]),
          )
          .digest("base64url");
        if (confirmation === undefined)
          return {
            status: "preview",
            confirmation: expected,
            effects: {
              assignments: effects.assignments,
              requests: effects.requests,
              reminders: effects.reminders,
            },
          } as const;
        if (!timingSafeEqual(Buffer.from(confirmation), Buffer.from(expected)))
          return { status: "conflict-changed" } as const;
        const protectedWrite = await isWriteProtected(tx);
        if (!(await authenticateAccessToken(tx, accessToken, clock)))
          return { status: "unauthorized" } as const;
        if (!protectedWrite) return { status: "write-unavailable" } as const;
        if (
          !(await privatizationEffects.revoke(tx, scope, effects.fingerprint))
        )
          throw new PrivatizationChangedError();
        const categories = await tx.eventCategory.findMany({
          where: { eventId },
          select: {
            categoryId: true,
            nameAtRevision: true,
            catalogRevisionAtRevision: true,
          },
          orderBy: { categoryId: "asc" },
        });
        const event = await tx.event.update({
          where: { id: eventId, calendarId, revision },
          data: { visibility: "PRIVATE", revision: { increment: 1 } },
          select: eventProjection,
        });
        await tx.eventRevisionSnapshot.create({
          data: {
            eventId,
            revision,
            content: {
              ...previous,
              categoryIds: categories.map(({ categoryId }) => categoryId),
              categoryNames: snapshotCategoryNames(categories),
              civilDate: previous.civilDate.toISOString(),
              civilEndExclusive:
                previous.civilEndExclusive?.toISOString() ?? null,
              startsAt: previous.startsAt?.toISOString() ?? null,
              endsAt: previous.endsAt?.toISOString() ?? null,
              cancelledAt: null,
              deletedAt: null,
              completedAt: null,
            },
          },
        });
        await tx.eventChange.create({
          data: {
            eventId,
            revision: event.revision,
            operation: "PRIVATIZED",
            actorId: session.userId,
            occurredAt: clock(),
          },
        });
        const customModalityName = await currentModalityName(
          tx,
          calendarId,
          event,
        );
        if (!(await authenticateAccessToken(tx, accessToken, clock)))
          throw new CategorySessionExpiredError();
        return {
          status: "ok",
          event: { ...event, customModalityName },
        } as const;
      });
    } catch (error) {
      if (error instanceof CategorySessionExpiredError)
        return { status: "unauthorized" } as const;
      if (error instanceof PrivatizationChangedError)
        return { status: "conflict-changed" } as const;
      throw error;
    }
  }

  return {
    previewPrivatization: (
      accessToken: unknown,
      calendarId: string,
      mutation: unknown,
    ) => privatize(accessToken, calendarId, mutation),
    confirmPrivatization: (
      accessToken: unknown,
      calendarId: string,
      mutation: unknown,
      confirmation: string,
    ) => privatize(accessToken, calendarId, mutation, confirmation),
    async availability(
      accessToken: unknown,
      calendarId: string,
      query: unknown,
    ) {
      const parsed = availabilityInput.safeParse(query);
      if (!target.safeParse(calendarId).success || !parsed.success)
        return { status: "invalid" } as const;
      const start = new Date(parsed.data.start);
      const end = new Date(parsed.data.end);
      const offset = (parsed.data.page - 1) * parsed.data.pageSize;
      if (
        end <= start ||
        !Number.isSafeInteger(offset) ||
        offset > 2_147_483_647
      )
        return { status: "invalid" } as const;
      return guardedTransaction(async (tx) => {
        const session = await authenticateAccessToken(tx, accessToken, clock);
        if (!session) return { status: "unauthorized" } as const;
        const access = await lockCalendarAccess(tx, calendarId, session.userId);
        if (!(await authenticateAccessToken(tx, accessToken, clock)))
          return { status: "unauthorized" } as const;
        if (!access) return { status: "not-found" } as const;
        const occupied = await tx.$queryRaw<
          Array<{ start: Date; end: Date | null }>
        >`
          WITH slots AS (
            SELECT id,
              CASE WHEN time_kind = 'ALL_DAY' THEN civil_date::timestamp AT TIME ZONE time_zone ELSE starts_at END AS start,
              CASE WHEN time_kind = 'ALL_DAY' THEN COALESCE(civil_end_exclusive, civil_date + 1)::timestamp AT TIME ZONE time_zone ELSE ends_at END AS "end"
            FROM events
            WHERE calendar_id = ${calendarId}::uuid AND deleted_at IS NULL AND cancelled_at IS NULL
              AND (time_kind = 'TIMED' OR (time_kind = 'ALL_DAY' AND all_day_busy))
          )
          SELECT start, "end" FROM slots
          WHERE start < ${end} AND ("end" > ${start} OR ("end" IS NULL AND start >= ${start}))
          ORDER BY start, id LIMIT ${parsed.data.pageSize} OFFSET ${offset}
        `;
        if (!(await authenticateAccessToken(tx, accessToken, clock)))
          return { status: "unauthorized" } as const;
        return { status: "ok", occupied } as const;
      });
    },
    async setCategories(
      accessToken: unknown,
      calendarId: string,
      mutation: unknown,
      body: unknown,
    ) {
      const targetData = mutationTarget.safeParse(mutation);
      const categories = z
        .strictObject({
          categoryIds: z
            .array(z.uuid())
            .max(10)
            .refine((ids) => new Set(ids).size === ids.length),
        })
        .safeParse(body);
      if (
        !target.safeParse(calendarId).success ||
        !targetData.success ||
        !categories.success
      )
        return { status: "invalid" } as const;
      const { eventId, revision } = targetData.data;
      try {
        return await guardedTransaction(async (tx) => {
          const session = await authenticateAccessToken(tx, accessToken, clock);
          if (!session) return { status: "unauthorized" } as const;
          const [owned] = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT id FROM calendars WHERE id = ${calendarId}::uuid
            AND owner_id = ${session.userId}::uuid FOR UPDATE
          `;
          if (!(await authenticateAccessToken(tx, accessToken, clock)))
            return { status: "unauthorized" } as const;
          if (!owned) return { status: "not-found" } as const;
          const previous = await tx.event.findFirst({
            where: { id: eventId, calendarId },
            select: eventProjection,
          });
          if (!previous) return { status: "not-found" } as const;
          if (previous.revision !== revision)
            return { status: "stale-revision" } as const;
          if (
            previous.deletedAt ||
            previous.cancelledAt ||
            previous.completedAt
          )
            return { status: "invalid-state" } as const;
          const past = await isPastEvent(tx, calendarId, eventId, clock());
          if (!(await authenticateAccessToken(tx, accessToken, clock)))
            return { status: "unauthorized" } as const;
          if (past) return { status: "invalid-state" } as const;
          const validCount = await tx.agendaCatalogEntry.count({
            where: {
              calendarId,
              kind: "CATEGORY",
              retiredAt: null,
              id: { in: categories.data.categoryIds },
            },
          });
          if (validCount !== categories.data.categoryIds.length)
            return { status: "invalid" } as const;
          const previousCategories = await tx.eventCategory.findMany({
            where: { eventId },
            select: {
              categoryId: true,
              nameAtRevision: true,
              catalogRevisionAtRevision: true,
            },
            orderBy: { categoryId: "asc" },
          });
          const protectedWrite = await isWriteProtected(tx);
          if (!(await authenticateAccessToken(tx, accessToken, clock)))
            return { status: "unauthorized" } as const;
          if (!protectedWrite) return { status: "write-unavailable" } as const;
          await tx.eventCategory.deleteMany({ where: { eventId } });
          if (categories.data.categoryIds.length) {
            await tx.eventCategory.createMany({
              data: categories.data.categoryIds.map((categoryId) => ({
                eventId,
                calendarId,
                categoryId,
              })),
            });
          }
          const event = await tx.event.update({
            where: { id: eventId, calendarId, revision },
            data: { revision: { increment: 1 } },
            select: eventProjection,
          });
          await tx.eventRevisionSnapshot.create({
            data: {
              eventId,
              revision,
              content: {
                ...previous,
                civilDate: previous.civilDate.toISOString(),
                civilEndExclusive:
                  previous.civilEndExclusive?.toISOString() ?? null,
                startsAt: previous.startsAt?.toISOString() ?? null,
                endsAt: previous.endsAt?.toISOString() ?? null,
                deletedAt: null,
                cancelledAt: null,
                categoryIds: previousCategories.map(
                  ({ categoryId }) => categoryId,
                ),
                categoryNames: snapshotCategoryNames(previousCategories),
              },
            },
          });
          await tx.eventChange.create({
            data: {
              eventId,
              revision: event.revision,
              operation: "EDITED",
              actorId: session.userId,
              occurredAt: clock(),
            },
          });
          const customModalityName = await currentModalityName(
            tx,
            calendarId,
            event,
          );
          if (!(await authenticateAccessToken(tx, accessToken, clock)))
            throw new CategorySessionExpiredError();
          return {
            status: "ok",
            event: {
              ...event,
              customModalityName,
              categoryIds: categories.data.categoryIds,
            },
          } as const;
        });
      } catch (error) {
        if (error instanceof CategorySessionExpiredError)
          return { status: "unauthorized" } as const;
        throw error;
      }
    },
    list: (accessToken: unknown, calendarId: string) =>
      readEvents(accessToken, calendarId, {}),
    search: readEvents,
    async deleted(accessToken: unknown, calendarId: string, query: unknown) {
      const page = paginationInput.safeParse(query);
      if (!target.safeParse(calendarId).success || !page.success)
        return { status: "invalid" } as const;
      const offset = (page.data.page - 1) * page.data.pageSize;
      if (!Number.isSafeInteger(offset) || offset > 2_147_483_647)
        return { status: "invalid" } as const;

      return guardedTransaction(async (tx) => {
        const session = await authenticateAccessToken(tx, accessToken, clock);
        if (!session) return { status: "unauthorized" } as const;
        const access = await lockCalendarAccess(tx, calendarId, session.userId);
        if (!(await authenticateAccessToken(tx, accessToken, clock)))
          return { status: "unauthorized" } as const;
        if (!access || access.linkId) return { status: "not-found" } as const;
        const events = await tx.event.findMany({
          where: { calendarId, deletedAt: { not: null } },
          select: eventProjection,
          orderBy: [{ deletedAt: "desc" }, { id: "asc" }],
          skip: offset,
          take: page.data.pageSize,
        });
        if (!(await authenticateAccessToken(tx, accessToken, clock)))
          return { status: "unauthorized" } as const;
        return { status: "ok", events } as const;
      });
    },
    async history(
      accessToken: unknown,
      calendarId: string,
      eventId: string,
      query: unknown,
    ) {
      const page = paginationInput.safeParse(query);
      if (
        !target.safeParse(calendarId).success ||
        !target.safeParse(eventId).success ||
        !page.success
      )
        return { status: "invalid" } as const;
      const offset = (page.data.page - 1) * page.data.pageSize;
      if (!Number.isSafeInteger(offset) || offset > 2_147_483_647)
        return { status: "invalid" } as const;
      return guardedTransaction(async (tx) => {
        const session = await authenticateAccessToken(tx, accessToken, clock);
        if (!session) return { status: "unauthorized" } as const;
        const access = await lockCalendarAccess(tx, calendarId, session.userId);
        if (!(await authenticateAccessToken(tx, accessToken, clock)))
          return { status: "unauthorized" } as const;
        if (!access) return { status: "not-found" } as const;
        const event = await tx.event.findFirst({
          where: { id: eventId, calendarId },
          select: { id: true, visibility: true, deletedAt: true },
        });
        if (!(await authenticateAccessToken(tx, accessToken, clock)))
          return { status: "unauthorized" } as const;
        if (
          !event ||
          (access.linkId && (event.visibility !== "SHARED" || event.deletedAt))
        )
          return { status: "not-found" } as const;
        if (access.linkId) {
          const [grant] = await tx.$queryRaw<Array<{ exists: boolean }>>`
            SELECT EXISTS (
              SELECT 1 FROM event_history_access
              WHERE event_id = ${eventId}::uuid AND link_id = ${access.linkId}::uuid
                AND link_revision = ${access.linkRevision} AND revoked_at_event_revision IS NULL
            ) AS exists
          `;
          if (!grant?.exists) {
            if (!(await authenticateAccessToken(tx, accessToken, clock)))
              return { status: "unauthorized" } as const;
            return { status: "not-found" } as const;
          }
        }
        const history = access.linkId
          ? await tx.$queryRaw<Array<{ revision: number; content: unknown }>>`
              SELECT s.revision, s.content
              FROM event_revision_snapshots s
              JOIN event_history_access a ON a.event_id = s.event_id AND a.event_revision = s.revision
              WHERE s.event_id = ${eventId}::uuid
                AND a.link_id = ${access.linkId}::uuid AND a.link_revision = ${access.linkRevision}
                AND a.revoked_at_event_revision IS NULL
              ORDER BY s.revision DESC LIMIT ${page.data.pageSize} OFFSET ${offset}
            `
          : await tx.eventRevisionSnapshot.findMany({
              where: { eventId },
              select: { revision: true, content: true },
              orderBy: { revision: "desc" },
              skip: offset,
              take: page.data.pageSize,
            });
        if (!(await authenticateAccessToken(tx, accessToken, clock)))
          return { status: "unauthorized" } as const;
        return { status: "ok", history } as const;
      });
    },
    async listResponsibles(accessToken: unknown, calendarId: string, eventId: string) {
      if (!target.safeParse(calendarId).success || !target.safeParse(eventId).success)
        return { status: "invalid" } as const;
      return guardedTransaction(async (tx) => {
        const session = await authenticateAccessToken(tx, accessToken, clock);
        if (!session) return { status: "unauthorized" } as const;
        const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM calendars WHERE id = ${calendarId}::uuid AND owner_id = ${session.userId}::uuid FOR UPDATE
        `;
        if (!calendar) return { status: "not-found" } as const;
        const event = await tx.event.findFirst({ where: { id: eventId, calendarId, deletedAt: null }, select: { id: true } });
        if (!event) return { status: "not-found" } as const;
        const assignments = await tx.$queryRaw<Array<{ id: string; assigneeId: string; completedAt: Date | null }>>`
          SELECT id, assignee_id AS "assigneeId", completed_at AS "completedAt"
          FROM event_assignments WHERE event_id = ${eventId}::uuid AND calendar_id = ${calendarId}::uuid
            AND removed_at IS NULL ORDER BY id
        `;
        if (!(await authenticateAccessToken(tx, accessToken, clock))) return { status: "unauthorized" } as const;
        return { status: "ok", assignments } as const;
      });
    },
    async assignResponsible(accessToken: unknown, calendarId: string, mutation: unknown, assignee: unknown) {
      const parsed = mutationTarget.safeParse(mutation);
      const subject = z.strictObject({ assigneeId: z.uuid() }).safeParse(assignee);
      if (!target.safeParse(calendarId).success || !parsed.success || !subject.success)
        return { status: "invalid" } as const;
      return guardedTransaction(async (tx) => {
        const session = await authenticateAccessToken(tx, accessToken, clock);
        if (!session) return { status: "unauthorized" } as const;
        const [calendar] = await tx.$queryRaw<Array<{ owner_id: string }>>`
          SELECT owner_id FROM calendars WHERE id = ${calendarId}::uuid AND owner_id = ${session.userId}::uuid FOR UPDATE`;
        if (!calendar) return { status: "not-found" } as const;
        let epoch: { id: string; revision: number } | undefined;
        if (subject.data.assigneeId !== calendar.owner_id) {
          [epoch] = await tx.$queryRaw<Array<{ id: string; revision: number }>>`
            SELECT id, revision FROM owner_assistant_links WHERE owner_id = ${calendar.owner_id}::uuid
              AND assistant_id = ${subject.data.assigneeId}::uuid AND status = 'ACTIVE' FOR SHARE`;
          if (!epoch) return { status: "not-found" } as const;
        }
        const { eventId, revision } = parsed.data;
        await tx.$queryRaw`SELECT id FROM events WHERE id = ${eventId}::uuid AND calendar_id = ${calendarId}::uuid FOR UPDATE`;
        const previous = await tx.event.findFirst({ where: { id: eventId, calendarId }, select: eventProjection });
        if (!previous) return { status: "not-found" } as const;
        if (previous.revision !== revision) return { status: "stale-revision" } as const;
        if (previous.visibility !== "SHARED" || previous.deletedAt || previous.cancelledAt || previous.completedAt ||
          await isPastEvent(tx, calendarId, eventId, clock())) return { status: "invalid-state" } as const;
        const [existing] = await tx.$queryRaw<Array<{ id: string; assignee_link_id: string | null; assignee_link_revision: number | null }>>`
          SELECT id, assignee_link_id, assignee_link_revision FROM event_assignments
          WHERE event_id = ${eventId}::uuid AND assignee_id = ${subject.data.assigneeId}::uuid AND removed_at IS NULL`;
        if (!(await authenticateAccessToken(tx, accessToken, clock))) return { status: "unauthorized" } as const;
        if (existing) {
          if (epoch && (existing.assignee_link_id !== epoch.id || existing.assignee_link_revision !== epoch.revision))
            return { status: "invalid-state" } as const;
          return { status: "ok", assignmentId: existing.id, revision } as const;
        }
        if (!assignmentEffects) return { status: "write-unavailable" } as const;
        const categories = await tx.eventCategory.findMany({ where: { eventId },
          select: { categoryId: true, nameAtRevision: true, catalogRevisionAtRevision: true }, orderBy: { categoryId: "asc" } });
        if (!(await isWriteProtected(tx))) return { status: "write-unavailable" } as const;
        if (!(await authenticateAccessToken(tx, accessToken, clock))) return { status: "unauthorized" } as const;
        const id = randomUUID();
        const occurredAt = clock();
        await tx.$executeRaw`INSERT INTO event_assignments
          (id, event_id, calendar_id, assignee_id, assigned_by_id, created_at, assignee_link_id, assignee_link_revision)
          VALUES (${id}::uuid, ${eventId}::uuid, ${calendarId}::uuid, ${subject.data.assigneeId}::uuid,
            ${session.userId}::uuid, ${occurredAt}, ${epoch?.id ?? null}::uuid, ${epoch?.revision ?? null}::integer)`;
        const event = await tx.event.update({ where: { id: eventId, calendarId, revision },
          data: { revision: { increment: 1 } }, select: { revision: true } });
        await tx.eventRevisionSnapshot.create({ data: { eventId, revision, content: {
          ...previous, civilDate: previous.civilDate.toISOString(), civilEndExclusive: previous.civilEndExclusive?.toISOString() ?? null,
          startsAt: previous.startsAt?.toISOString() ?? null, endsAt: previous.endsAt?.toISOString() ?? null,
          deletedAt: null, cancelledAt: null, completedAt: null,
          categoryIds: categories.map(({ categoryId }) => categoryId), categoryNames: snapshotCategoryNames(categories),
        } } });
        await tx.eventChange.create({ data: { eventId, revision: event.revision, operation: "EDITED", actorId: session.userId, occurredAt } });
        await tx.$executeRaw`INSERT INTO assignment_changes (assignment_id, event_id, event_revision, actor_id, occurred_at)
          VALUES (${id}::uuid, ${eventId}::uuid, ${event.revision}, ${session.userId}::uuid, ${occurredAt})`;
        await assignmentEffects.prepare(tx, { calendarId, eventId, ownerId: calendar.owner_id, assigneeId: subject.data.assigneeId, assignmentId: id, revision: revision + 1 });
        if (!(await authenticateAccessToken(tx, accessToken, clock))) throw new CategorySessionExpiredError();
        return { status: "ok", assignmentId: id, revision: event.revision } as const;
      }).catch((error: unknown) => {
        if (error instanceof CategorySessionExpiredError) return { status: "unauthorized" } as const;
        throw error;
      });
    },
    async myAssignment(accessToken: unknown, calendarId: string, eventId: string) {
      return guardedTransaction((tx) => readOwnAssignment(tx, accessToken, calendarId, eventId, clock));
    },
    async acknowledge(accessToken: unknown, calendarId: string, raw: unknown) {
      try {
        return await guardedTransaction((tx) => acknowledgeAssignment(tx, accessToken, { ...(typeof raw === "object" && raw !== null ? raw : {}), calendarId }, clock, isWriteProtected));
      } catch (error) {
        if (error instanceof AcknowledgementSessionExpired) return { status: "unauthorized" } as const;
        throw error;
      }
    },
    async get(accessToken: unknown, calendarId: string, eventId: string) {
      const result = await readEvents(accessToken, calendarId, {}, eventId);
      if (result.status !== "ok") return result;
      const [event] = result.events;
      return event
        ? ({ status: "ok", event, etag: result.etag } as const)
        : ({ status: "not-found" } as const);
    },
    edit: (
      accessToken: unknown,
      calendarId: string,
      mutation: unknown,
      body: unknown,
      confirmation?: string,
    ) =>
      changeEvent(accessToken, calendarId, mutation, {
        kind: "EDITED",
        body,
        confirmation,
      }),
    correctHistory: (
      accessToken: unknown,
      calendarId: string,
      mutation: unknown,
      body: unknown,
    ) =>
      changeEvent(accessToken, calendarId, mutation, {
        kind: "HISTORICAL_CORRECTED",
        body,
      }),
    complete: (accessToken: unknown, calendarId: string, mutation: unknown) =>
      changeEvent(accessToken, calendarId, mutation, { kind: "COMPLETED" }),
    cancel: (accessToken: unknown, calendarId: string, mutation: unknown) =>
      changeEvent(accessToken, calendarId, mutation, { kind: "CANCELLED" }),
    delete: (accessToken: unknown, calendarId: string, mutation: unknown) =>
      changeEvent(accessToken, calendarId, mutation, { kind: "DELETED" }),
    restore: (
      accessToken: unknown,
      calendarId: string,
      mutation: unknown,
      confirmation?: string,
    ) =>
      changeEvent(accessToken, calendarId, mutation, {
        kind: "RESTORED",
        confirmation,
      }),

    async create(
      accessToken: unknown,
      calendarId: string,
      body: unknown,
      confirmation?: string,
    ) {
      const parsed = eventInput.safeParse(body);
      if (!target.safeParse(calendarId).success || !parsed.success)
        return { status: "invalid" } as const;

      const input = parsed.data;
      if (input.modality === "IN_PERSON" && !input.address)
        return { status: "invalid" } as const;

      return guardedTransaction(async (tx) => {
          const session = await authenticateAccessToken(tx, accessToken, clock);
          if (!session) return { status: "unauthorized" } as const;
          const access = await lockCalendarAccess(
            tx,
            calendarId,
            session.userId,
          );
          if (!(await authenticateAccessToken(tx, accessToken, clock))) {
            return { status: "unauthorized" } as const;
          }
          if (!access || (access.linkId && input.visibility !== "SHARED")) {
            return { status: "not-found" } as const;
          }
          const categoryIds = input.categoryIds ?? [];
          const categoryCount = await tx.agendaCatalogEntry.count({
            where: {
              calendarId,
              kind: "CATEGORY",
              retiredAt: null,
              id: { in: categoryIds },
            },
          });
          if (categoryCount !== categoryIds.length)
            return { status: "invalid" } as const;
          const customModality = await resolveModality(tx, calendarId, input);
          if (!customModality) return { status: "invalid" } as const;

          const resolved = await resolveEventTime(tx, input);
          if (!resolved) return { status: "invalid" } as const;
          const { busyStart, busyEnd, ...time } = resolved;
          const conflict = await checkConflicts(
            tx,
            accessToken,
            session.sessionId,
            calendarId,
            ["CREATED", access, input],
            null,
            busyStart,
            busyEnd,
            confirmation,
          );
          if (conflict) return conflict;

          const writeProtected = await isWriteProtected(tx);
          if (!(await authenticateAccessToken(tx, accessToken, clock))) {
            return { status: "unauthorized" } as const;
          }
          if (!writeProtected) return { status: "write-unavailable" } as const;

          const occurredAt = clock();
          const event = await tx.event.create({
            data: {
              ...time,
              id: randomUUID(),
              calendarId,
              createdById: session.userId,
              createdThroughLinkId: access.linkId,
              createdThroughLinkRevision: access.linkRevision,
              title: input.title,
              reason: input.reason,
              location: input.location,
              personName: input.personName ?? null,
              caseReference: input.caseReference ?? null,
              address: input.address,
              visibility: input.visibility,
              priority: input.priority,
              modality: input.modality,
              customModalityId: customModality.id,
              customModalityKind: customModality.id ? "MODALITY" : null,
              customModalityName: customModality.name,
              timeKind: input.timeKind,
              civilDate: new Date(input.civilDate),
              timeZone: input.timeZone,
              createdAt: occurredAt,
            },
            select: eventProjection,
          });
          if (categoryIds.length) {
            await tx.eventCategory.createMany({
              data: categoryIds.map((categoryId) => ({
                eventId: event.id,
                calendarId,
                categoryId,
              })),
            });
          }
          await tx.eventChange.create({
            data: {
              eventId: event.id,
              revision: event.revision,
              operation: "CREATED",
              actorId: session.userId,
              linkId: access.linkId,
              linkRevision: access.linkRevision,
              occurredAt,
            },
          });
          if (!(await authenticateAccessToken(tx, accessToken, clock)))
            throw new CategorySessionExpiredError();
          return {
            status: "created",
            event: { ...event, categoryIds },
          } as const;
        })
        .catch((error: unknown) => {
          if (error instanceof CategorySessionExpiredError)
            return { status: "unauthorized" } as const;
          throw error;
        });
    },
  };
}
