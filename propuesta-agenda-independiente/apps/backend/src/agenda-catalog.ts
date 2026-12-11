import {
  withExperimentalJournalGuard,
  type ExperimentalJournalOptions,
} from "./durable-experimental-closure.js";
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { cacheScopeKey } from "./cache-scope-key.js";

const uuid = z.uuid();
const kindSchema = z.enum(["CATEGORY", "MODALITY"]);
const text = z
  .string()
  .refine((value) => value.trim().length > 0 && !value.includes("\0"));
const entryInput = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("CATEGORY"), name: text, color: text }),
  z.strictObject({ kind: z.literal("MODALITY"), name: text }),
]);
const renameInput = z.strictObject({
  name: text,
  revision: z.int32().positive(),
});

type Kind = z.infer<typeof kindSchema>;
type Entry = {
  id: string;
  kind: Kind;
  name: string;
  color: string | null;
  revision: number;
};
type Dependencies = {
  prisma: PrismaClient;
  journal?: ExperimentalJournalOptions;
  clock: () => Date;
  isWriteProtected: (tx: Prisma.TransactionClient) => Promise<boolean>;
  isCategoryColorAllowed: (color: string) => boolean;
};

class CatalogSessionExpiredError extends Error {}

function normalizedCatalogName(name: string) {
  return name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function createAgendaCatalogService({
  prisma,
  journal,
  clock,
  isWriteProtected,
  isCategoryColorAllowed,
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
  async function getAccess(
    tx: Prisma.TransactionClient,
    accessToken: unknown,
    calendarId: string,
    ownerOnly: boolean,
  ) {
    const session = await authenticateAccessToken(tx, accessToken, clock);
    if (!session) return { status: "unauthorized" } as const;

    const [calendar] = await tx.$queryRaw<Array<{ owner_id: string }>>`
      SELECT owner_id FROM calendars
      WHERE id = ${calendarId}::uuid AND (
        owner_id = ${session.userId}::uuid OR (
          NOT ${ownerOnly} AND EXISTS (
            SELECT 1 FROM owner_assistant_links
            WHERE owner_id = calendars.owner_id
              AND assistant_id = ${session.userId}::uuid AND status = 'ACTIVE'
          )
        )
      )
      FOR UPDATE
    `;
    if (!calendar) {
      return (await authenticateAccessToken(tx, accessToken, clock))
        ? ({ status: "not-found" } as const)
        : ({ status: "unauthorized" } as const);
    }

    let link: { id: string; revision: number } | null = null;
    if (calendar.owner_id !== session.userId) {
      const [current] = await tx.$queryRaw<
        Array<{ id: string; revision: number }>
      >`
        SELECT id, revision FROM owner_assistant_links
        WHERE owner_id = ${calendar.owner_id}::uuid
          AND assistant_id = ${session.userId}::uuid AND status = 'ACTIVE'
        FOR SHARE
      `;
      if (!current) {
        return (await authenticateAccessToken(tx, accessToken, clock))
          ? ({ status: "not-found" } as const)
          : ({ status: "unauthorized" } as const);
      }
      link = current;
    }
    return {
      status: "ok",
      actorId: session.userId,
      sessionId: session.sessionId,
      ownerId: calendar.owner_id,
      link,
    } as const;
  }

  function renameEntry(
    accessToken: unknown,
    calendarId: string,
    entryId: string,
    body: unknown,
    kind: Kind,
  ) {
    const parsed = renameInput.safeParse(body);
    if (
      !uuid.safeParse(calendarId).success ||
      !uuid.safeParse(entryId).success ||
      !parsed.success
    )
      return Promise.resolve({ status: "invalid" } as const);

    return guardedTransaction(async (tx) => {
        const access = await getAccess(
          tx,
          accessToken,
          calendarId,
          kind === "CATEGORY",
        );
        if (access.status !== "ok") return access;
        const protectedWrite = await isWriteProtected(tx);
        if (!(await authenticateAccessToken(tx, accessToken, clock)))
          return { status: "unauthorized" } as const;
        if (!protectedWrite) return { status: "write-unavailable" } as const;

        const entries = await tx.agendaCatalogEntry.findMany({
          where: { calendarId, kind },
          select: { id: true, name: true, revision: true, retiredAt: true },
        });
        const previous = entries.find((entry) => entry.id === entryId);
        if (!previous || previous.retiredAt)
          return { status: "not-found" } as const;
        if (previous.revision !== parsed.data.revision)
          return { status: "stale-revision" } as const;
        if (
          entries.some(
            (entry) =>
              entry.id !== entryId &&
              (kind === "MODALITY" || entry.retiredAt === null) &&
              normalizedCatalogName(entry.name) ===
                normalizedCatalogName(parsed.data.name),
          )
        )
          return { status: "duplicate-name" } as const;
        if (!(await authenticateAccessToken(tx, accessToken, clock)))
          return { status: "unauthorized" } as const;

        await tx.$executeRaw`
          INSERT INTO agenda_catalog_name_history (entry_id, revision, name)
          VALUES (${entryId}::uuid, ${previous.revision}, ${previous.name})
        `;
        const entry = await tx.agendaCatalogEntry.update({
          where: { id: entryId },
          data: { name: parsed.data.name, revision: { increment: 1 } },
          select: {
            id: true,
            kind: true,
            name: true,
            color: true,
            revision: true,
          },
        });
        await tx.agendaCatalogChange.create({
          data: {
            entryId,
            revision: entry.revision,
            action: "RENAMED",
            calendarId,
            actorId: access.actorId,
            linkId: access.link?.id,
            linkRevision: access.link?.revision,
            occurredAt: clock(),
          },
        });
        if (!(await authenticateAccessToken(tx, accessToken, clock)))
          throw new CatalogSessionExpiredError();
        return { status: "ok", entry } as const;
      })
      .catch((error: unknown) => {
        if (error instanceof CatalogSessionExpiredError)
          return { status: "unauthorized" } as const;
        throw error;
      });
  }

  return {
    list(
      accessToken: unknown,
      calendarId: string,
      kind: unknown,
      query: unknown = {},
    ) {
      const parsed = kindSchema.safeParse(kind);
      const options = z
        .strictObject({ includeRetired: z.enum(["true", "false"]).optional() })
        .safeParse(query);
      if (
        !uuid.safeParse(calendarId).success ||
        !parsed.success ||
        !options.success
      )
        return Promise.resolve({ status: "invalid" } as const);

      return guardedTransaction(async (tx) => {
        const access = await getAccess(
          tx,
          accessToken,
          calendarId,
          options.data.includeRetired === "true",
        );
        if (access.status !== "ok") return access;

        const entries = await tx.agendaCatalogEntry.findMany({
          where: {
            calendarId,
            kind: parsed.data,
            ...(options.data.includeRetired === "true"
              ? {}
              : { retiredAt: null }),
          },
          select: {
            id: true,
            kind: true,
            name: true,
            color: true,
            revision: true,
            retiredAt: true,
          },
          orderBy: [{ name: "asc" }, { id: "asc" }],
        });
        if (!(await authenticateAccessToken(tx, accessToken, clock)))
          return { status: "unauthorized" } as const;
        // Hash the exact projected representation, including revisions and ordering,
        // under the same locks used for authorization and catalog writes.
        const etag = `"${cacheScopeKey({
          sessionId: access.sessionId,
          actorId: access.actorId,
          ownerId: access.ownerId,
          representation: "catalog:v1",
          parameters: JSON.stringify([
            calendarId.toLowerCase(),
            parsed.data,
            options.data.includeRetired === "true",
            access.link?.id ?? null,
            access.link?.revision ?? null,
          ]),
          revision: JSON.stringify({ entries }),
        })}"`;
        return { status: "ok", entries, etag } as const;
      });
    },

    changeRetirement(
      accessToken: unknown,
      calendarId: string,
      entryId: string,
      kind: unknown,
      revision: unknown,
      mode: "retire" | "restore",
    ) {
      const parsedKind = kindSchema.safeParse(kind);
      const parsedRevision = z.int32().positive().safeParse(revision);
      if (
        !uuid.safeParse(calendarId).success ||
        !uuid.safeParse(entryId).success ||
        !parsedKind.success ||
        !parsedRevision.success
      )
        return Promise.resolve({ status: "invalid" } as const);
      return guardedTransaction(async (tx) => {
          const access = await getAccess(
            tx,
            accessToken,
            calendarId,
            parsedKind.data === "CATEGORY",
          );
          if (access.status !== "ok") return access;
          const entry = await tx.agendaCatalogEntry.findFirst({
            where: { id: entryId, calendarId, kind: parsedKind.data },
          });
          if (!(await authenticateAccessToken(tx, accessToken, clock)))
            return { status: "unauthorized" } as const;
          if (!entry) return { status: "not-found" } as const;
          if (entry.revision !== parsedRevision.data)
            return { status: "stale-revision" } as const;
          if ((mode === "retire") === (entry.retiredAt !== null))
            return { status: "invalid-state" } as const;
          if (mode === "retire") {
            const checkedAt = clock();
            const [active] = await tx.$queryRaw<Array<{ exists: boolean }>>`
            SELECT EXISTS (
              SELECT 1 FROM events e
              WHERE (
                (${parsedKind.data} = 'CATEGORY' AND EXISTS (SELECT 1 FROM event_categories ec WHERE ec.event_id = e.id AND ec.category_id = ${entryId}::uuid))
                OR (${parsedKind.data} = 'MODALITY' AND e.custom_modality_id = ${entryId}::uuid)
              )
                AND e.deleted_at IS NULL AND e.cancelled_at IS NULL AND e.completed_at IS NULL
                AND (
                  (e.time_kind = 'TIMED' AND (
                    e.ends_at > ${checkedAt}
                    OR (e.ends_at IS NULL AND e.civil_date >= (${checkedAt}::timestamptz AT TIME ZONE e.time_zone)::date)
                  ))
                  OR (e.time_kind <> 'TIMED' AND COALESCE(e.civil_end_exclusive, e.civil_date + 1) > (${checkedAt}::timestamptz AT TIME ZONE e.time_zone)::date)
                )
            ) AS "exists"
          `;
            if (!(await authenticateAccessToken(tx, accessToken, clock)))
              return { status: "unauthorized" } as const;
            if (active.exists)
              return { status: "active-associations" } as const;
          }
          if (mode === "restore") {
            const others = await tx.agendaCatalogEntry.findMany({
              where: {
                calendarId,
                kind: parsedKind.data,
                retiredAt: null,
                NOT: { id: entryId },
              },
              select: { name: true },
            });
            if (!(await authenticateAccessToken(tx, accessToken, clock)))
              return { status: "unauthorized" } as const;
            if (
              others.some(
                (other) =>
                  normalizedCatalogName(other.name) ===
                  normalizedCatalogName(entry.name),
              )
            )
              return { status: "duplicate-name" } as const;
            if (others.length >= 10)
              return { status: "limit-reached" } as const;
          }
          const protectedWrite = await isWriteProtected(tx);
          if (!(await authenticateAccessToken(tx, accessToken, clock)))
            return { status: "unauthorized" } as const;
          if (!protectedWrite) return { status: "write-unavailable" } as const;
          const updated = await tx.agendaCatalogEntry.update({
            where: { id: entryId },
            data: {
              retiredAt: mode === "retire" ? clock() : null,
              revision: { increment: 1 },
            },
            select: {
              id: true,
              kind: true,
              name: true,
              color: true,
              revision: true,
              retiredAt: true,
            },
          });
          await tx.agendaCatalogChange.create({
            data: {
              entryId,
              revision: updated.revision,
              action: mode === "retire" ? "RETIRED" : "RESTORED",
              calendarId,
              actorId: access.actorId,
              linkId: access.link?.id,
              linkRevision: access.link?.revision,
              occurredAt: clock(),
            },
          });
          if (!(await authenticateAccessToken(tx, accessToken, clock)))
            throw new CatalogSessionExpiredError();
          return { status: "ok", entry: updated } as const;
        })
        .catch((error: unknown) => {
          if (error instanceof CatalogSessionExpiredError)
            return { status: "unauthorized" } as const;
          throw error;
        });
    },

    changeCategoryColor(accessToken: unknown, calendarId: string, entryId: string, body: unknown) {
      const parsed = z.strictObject({ color: text, revision: z.int32().positive() }).safeParse(body);
      if (!uuid.safeParse(calendarId).success || !uuid.safeParse(entryId).success || !parsed.success || !isCategoryColorAllowed(parsed.data.color))
        return Promise.resolve({ status: "invalid" } as const);
      return guardedTransaction(async (tx) => {
        const access = await getAccess(tx, accessToken, calendarId, true);
        if (access.status !== "ok") return access;
        const protectedWrite = await isWriteProtected(tx);
        if (!(await authenticateAccessToken(tx, accessToken, clock))) return { status: "unauthorized" } as const;
        if (!protectedWrite) return { status: "write-unavailable" } as const;
        const previous = await tx.agendaCatalogEntry.findFirst({
          where: { id: entryId, calendarId, kind: "CATEGORY", retiredAt: null },
          select: { id: true, name: true, revision: true },
        });
        if (!previous) return { status: "not-found" } as const;
        if (previous.revision !== parsed.data.revision) return { status: "stale-revision" } as const;
        await tx.agendaCatalogNameHistory.create({ data: { entryId, revision: previous.revision, name: previous.name } });
        const entry = await tx.agendaCatalogEntry.update({
          where: { id: entryId },
          data: { color: parsed.data.color, revision: { increment: 1 } },
          select: { id: true, kind: true, name: true, color: true, revision: true },
        });
        await tx.agendaCatalogChange.create({ data: {
          entryId, revision: entry.revision, action: "COLOR_CHANGED", calendarId,
          actorId: access.actorId, occurredAt: clock(),
        } });
        if (!(await authenticateAccessToken(tx, accessToken, clock))) throw new CatalogSessionExpiredError();
        return { status: "ok", entry } as const;
      }).catch((error: unknown) => {
        if (error instanceof CatalogSessionExpiredError) return { status: "unauthorized" } as const;
        throw error;
      });
    },

    renameModality(
      accessToken: unknown,
      calendarId: string,
      entryId: string,
      body: unknown,
    ) {
      return renameEntry(accessToken, calendarId, entryId, body, "MODALITY");
    },
    renameCategory(
      accessToken: unknown,
      calendarId: string,
      entryId: string,
      body: unknown,
    ) {
      return renameEntry(accessToken, calendarId, entryId, body, "CATEGORY");
    },

    create(accessToken: unknown, calendarId: string, body: unknown) {
      const parsed = entryInput.safeParse(body);
      if (!uuid.safeParse(calendarId).success || !parsed.success)
        return Promise.resolve({ status: "invalid" } as const);

      const input = parsed.data;
      const color = input.kind === "CATEGORY" ? input.color : null;
      return guardedTransaction(async (tx) => {
          const access = await getAccess(
            tx,
            accessToken,
            calendarId,
            input.kind === "CATEGORY",
          );
          if (access.status !== "ok") return access;

          const protectedWrite = await isWriteProtected(tx);
          if (!(await authenticateAccessToken(tx, accessToken, clock)))
            return { status: "unauthorized" } as const;
          if (!protectedWrite) return { status: "write-unavailable" } as const;
          if (color !== null && !isCategoryColorAllowed(color))
            return { status: "invalid" } as const;

          // getAccess locks the owner's only calendar, serializing catalog writes.
          // Check existing names without rewriting historical entries.
          const existing = await tx.agendaCatalogEntry.findMany({
            where: { calendarId, kind: input.kind },
            select: { name: true, retiredAt: true },
          });
          if (!(await authenticateAccessToken(tx, accessToken, clock)))
            return { status: "unauthorized" } as const;
          const normalizedName = normalizedCatalogName(input.name);
          if (
            existing.some(
              ({ name, retiredAt }) =>
                (input.kind === "MODALITY" || retiredAt === null) &&
                normalizedCatalogName(name) === normalizedName,
            )
          )
            return { status: "duplicate-name" } as const;
          if (existing.filter((entry) => entry.retiredAt === null).length >= 10)
            return { status: "limit-reached" } as const;

          const [entry] = await tx.$queryRaw<Entry[]>`
          INSERT INTO agenda_catalog_entries (id, calendar_id, kind, name, color)
          VALUES (${randomUUID()}::uuid, ${calendarId}::uuid, ${input.kind}::"AgendaCatalogKind", ${input.name}, ${color})
          ON CONFLICT (calendar_id, kind, lower(name)) WHERE retired_at IS NULL DO NOTHING
          RETURNING id, kind, name, color, revision
        `;
          if (!entry) return { status: "duplicate-name" } as const;

          await tx.agendaCatalogChange.create({
            data: {
              entryId: entry.id,
              revision: entry.revision,
              action: "CREATED",
              calendarId,
              actorId: access.actorId,
              linkId: access.link?.id,
              linkRevision: access.link?.revision,
              occurredAt: clock(),
            },
          });
          if (!(await authenticateAccessToken(tx, accessToken, clock)))
            throw new CatalogSessionExpiredError();
          return { status: "created", entry } as const;
        })
        .catch((error: unknown) => {
          if (error instanceof CatalogSessionExpiredError)
            return { status: "unauthorized" } as const;
          throw error;
        });
    },
  };
}
