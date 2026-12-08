import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";

const uuid = z.uuid();
const kindSchema = z.enum(["CATEGORY", "MODALITY"]);
const text = z
  .string()
  .refine((value) => value.trim().length > 0 && !value.includes("\0"));
const entryInput = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("CATEGORY"), name: text, color: text }),
  z.strictObject({ kind: z.literal("MODALITY"), name: text }),
]);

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
  clock: () => Date;
  isWriteProtected: (tx: Prisma.TransactionClient) => Promise<boolean>;
  isCategoryColorAllowed: (color: string) => boolean;
};

class CatalogSessionExpiredError extends Error {}

export function createAgendaCatalogService({
  prisma,
  clock,
  isWriteProtected,
  isCategoryColorAllowed,
}: Dependencies) {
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
    return { status: "ok", actorId: session.userId, link } as const;
  }

  return {
    list(accessToken: unknown, calendarId: string, kind: unknown) {
      const parsed = kindSchema.safeParse(kind);
      if (!uuid.safeParse(calendarId).success || !parsed.success)
        return Promise.resolve({ status: "invalid" } as const);

      return prisma.$transaction(async (tx) => {
        const access = await getAccess(tx, accessToken, calendarId, false);
        if (access.status !== "ok") return access;

        const entries = await tx.agendaCatalogEntry.findMany({
          where: { calendarId, kind: parsed.data },
          select: {
            id: true,
            kind: true,
            name: true,
            color: true,
            revision: true,
          },
          orderBy: [{ name: "asc" }, { id: "asc" }],
        });
        if (!(await authenticateAccessToken(tx, accessToken, clock)))
          return { status: "unauthorized" } as const;
        return { status: "ok", entries } as const;
      });
    },

    create(accessToken: unknown, calendarId: string, body: unknown) {
      const parsed = entryInput.safeParse(body);
      if (!uuid.safeParse(calendarId).success || !parsed.success)
        return Promise.resolve({ status: "invalid" } as const);

      const input = parsed.data;
      const color = input.kind === "CATEGORY" ? input.color : null;
      return prisma
        .$transaction(async (tx) => {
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

          const [entry] = await tx.$queryRaw<Entry[]>`
          INSERT INTO agenda_catalog_entries (id, calendar_id, kind, name, color)
          VALUES (${randomUUID()}::uuid, ${calendarId}::uuid, ${input.kind}::"AgendaCatalogKind", ${input.name}, ${color})
          ON CONFLICT (calendar_id, kind, lower(name)) DO NOTHING
          RETURNING id, kind, name, color, revision
        `;
          if (!entry) return { status: "duplicate-name" } as const;

          await tx.agendaCatalogChange.create({
            data: {
              entryId: entry.id,
              revision: entry.revision,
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
