import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findOwnedCalendar } from "../src/calendar-repository.js";
import { listCalendarContexts } from "../src/calendar-context.js";
import {
  issueAuthenticatedSession,
  revokeOwnedSession,
} from "../src/session-tokens.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1") {
  throw new Error("Synthetic database consent and DATABASE_URL are required");
}
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test") {
  throw new Error(
    "Integration tests require the isolated local agenda_test database",
  );
}
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const users = Array.from({ length: 4 }, () => randomUUID());
const links = Array.from({ length: 6 }, () => randomUUID());
const initial = { status: "ACTIVE" as const, revision: 1 };

beforeAll(async () => {
  await prisma.user.createMany({ data: users.map((id) => ({ id })) });
});
afterAll(async () => {
  await prisma.ownerAssistantLink.deleteMany({ where: { id: { in: links } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

describe("owner and assistant link constraints", () => {
  it("permits several pairs but prevents a concurrent duplicate pair", async () => {
    const data = {
      ownerId: users[0],
      assistantId: users[1],
      ...initial,
    };
    const outcomes = await Promise.allSettled([
      prisma.ownerAssistantLink.create({ data: { id: links[0], ...data } }),
      prisma.ownerAssistantLink.create({ data: { id: links[1], ...data } }),
    ]);
    expect(
      outcomes.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      outcomes.filter((result) => result.status === "rejected")[0],
    ).toMatchObject({ reason: { code: "P2002" } });
    await prisma.ownerAssistantLink.createMany({
      data: [
        { id: links[2], ...data, assistantId: users[2] },
        { id: links[3], ...data, ownerId: users[3] },
      ],
    });
    expect(
      await prisma.ownerAssistantLink.count({ where: { id: { in: links } } }),
    ).toBe(3);
  });

  it("rejects missing owners and assistants", async () => {
    for (const [ownerId, assistantId] of [
      [randomUUID(), users[1]],
      [users[0], randomUUID()],
    ]) {
      await expect(
        prisma.ownerAssistantLink.create({
          data: {
            id: links[4],
            ownerId,
            assistantId,
            ...initial,
          },
        }),
      ).rejects.toMatchObject({ code: "P2003" });
    }
  });

  it("keeps an assistant's own calendar distinct from two owner links", async () => {
    const [assistant, ownerA, ownerB] = Array.from({ length: 3 }, () =>
      randomUUID(),
    );
    const calendarId = randomUUID();
    const linkIds = [randomUUID(), randomUUID()];
    try {
      await prisma.user.createMany({
        data: [assistant, ownerA, ownerB].map((id) => ({ id })),
      });
      await prisma.calendar.create({
        data: { id: calendarId, ownerId: assistant },
      });
      await prisma.ownerAssistantLink.createMany({
        data: [
          {
            id: linkIds[0],
            ownerId: ownerA,
            assistantId: assistant,
            ...initial,
          },
          {
            id: linkIds[1],
            ownerId: ownerB,
            assistantId: assistant,
            ...initial,
          },
        ],
      });
      const activeLinks = await prisma.ownerAssistantLink.findMany({
        where: { assistantId: assistant, status: "ACTIVE" },
        select: { ownerId: true },
      });
      expect(activeLinks.map((link) => link.ownerId)).toEqual(
        expect.arrayContaining([ownerA, ownerB]),
      );
      expect(activeLinks).toHaveLength(2);
      expect(
        await findOwnedCalendar(prisma, assistant, calendarId),
      ).not.toBeNull();
      expect(await findOwnedCalendar(prisma, ownerA, calendarId)).toBeNull();
      expect(await findOwnedCalendar(prisma, ownerB, calendarId)).toBeNull();
    } finally {
      await prisma.ownerAssistantLink.deleteMany({
        where: { id: { in: linkIds } },
      });
      await prisma.calendar.deleteMany({ where: { id: calendarId } });
      await prisma.user.deleteMany({
        where: { id: { in: [assistant, ownerA, ownerB] } },
      });
    }
  });

  it("restricts deletion of either referenced user", async () => {
    for (const id of [users[0], users[1]]) {
      await expect(prisma.user.delete({ where: { id } })).rejects.toMatchObject(
        { code: "P2003" },
      );
    }
  });

  it("lists personal and active work contexts for the current session", async () => {
    const [actorId, activeOwnerId, revokedOwnerId, unrelatedId] = users;
    const calendars = users.map((ownerId) => ({ id: randomUUID(), ownerId }));
    const activeLinkId = randomUUID();
    const revokedLinkId = randomUUID();
    const now = new Date("2026-01-01T12:00:00.000Z");
    const clock = () => now;
    const session = await prisma.$transaction((tx) =>
      issueAuthenticatedSession(tx, actorId, null, now),
    );
    if (session.status !== "issued") throw new Error("Synthetic login failed");

    try {
      await prisma.calendar.createMany({ data: calendars });
      await prisma.ownerAssistantLink.createMany({
        data: [
          {
            id: activeLinkId,
            ownerId: activeOwnerId,
            assistantId: actorId,
            ...initial,
          },
          {
            id: revokedLinkId,
            ownerId: revokedOwnerId,
            assistantId: actorId,
            ...initial,
          },
        ],
      });
      await prisma.ownerAssistantLink.update({
        where: { id: revokedLinkId },
        data: { status: "REVOKED", revision: 2 },
      });
      expect(calendars[3].ownerId).toBe(unrelatedId);
      expect(
        await listCalendarContexts(prisma, session.accessToken, clock),
      ).toEqual([
        { kind: "personal", calendarId: calendars[0].id },
        {
          kind: "work",
          calendarId: calendars[1].id,
          linkId: activeLinkId,
          linkRevision: 1,
        },
      ]);
      await prisma.$transaction((tx) =>
        revokeOwnedSession(tx, actorId, session.sessionId, now),
      );
      expect(
        await listCalendarContexts(prisma, session.accessToken, clock),
      ).toBeNull();
    } finally {
      await prisma.refreshToken.deleteMany({
        where: { sessionId: session.sessionId },
      });
      await prisma.authSession.delete({ where: { id: session.sessionId } });
      await prisma.ownerAssistantLink.deleteMany({
        where: { id: { in: [activeLinkId, revokedLinkId] } },
      });
      await prisma.calendar.deleteMany({
        where: { id: { in: calendars.map(({ id }) => id) } },
      });
    }
  });

  it("excludes a work context when revocation commits while the read waits", async () => {
    const ownerId = randomUUID();
    const assistantId = randomUUID();
    const calendarId = randomUUID();
    const linkId = randomUUID();
    const now = new Date("2026-01-01T12:00:00.000Z");
    let read:
      Promise<Awaited<ReturnType<typeof listCalendarContexts>>> | undefined;
    await prisma.user.createMany({
      data: [{ id: ownerId }, { id: assistantId }],
    });
    await prisma.calendar.create({ data: { id: calendarId, ownerId } });
    await prisma.ownerAssistantLink.create({
      data: { id: linkId, ownerId, assistantId, ...initial },
    });
    const session = await prisma.$transaction((tx) =>
      issueAuthenticatedSession(tx, assistantId, null, now),
    );
    if (session.status !== "issued") throw new Error("Synthetic login failed");
    try {
      await prisma.$transaction(async (tx) => {
        await tx.ownerAssistantLink.update({
          where: { id: linkId },
          data: { status: "REVOKED", revision: 2 },
        });
        read = listCalendarContexts(prisma, session.accessToken, () => now);
        let blocked = false;
        for (let attempt = 0; attempt < 100 && !blocked; attempt += 1) {
          await tx.$executeRaw`SELECT pg_stat_clear_snapshot()`;
          const rows = await tx.$queryRaw<Array<{ blocked: boolean }>>`
            SELECT EXISTS (
              SELECT 1 FROM pg_stat_activity
              WHERE datname = current_database()
                AND wait_event_type = 'Lock'
                AND query LIKE '%WITH active_links AS MATERIALIZED%'
            ) AS blocked
          `;
          blocked = rows[0].blocked;
          if (!blocked) await tx.$executeRaw`SELECT pg_sleep(0.02)`;
        }
        expect(blocked).toBe(true);
      });
      expect(await read).toEqual([]);
    } finally {
      await prisma.refreshToken.deleteMany({
        where: { sessionId: session.sessionId },
      });
      await prisma.authSession.delete({ where: { id: session.sessionId } });
      await prisma.ownerAssistantLink.delete({ where: { id: linkId } });
      await prisma.calendar.delete({ where: { id: calendarId } });
      await prisma.user.deleteMany({
        where: { id: { in: [ownerId, assistantId] } },
      });
    }
  });

  it("rejects self-links, invalid revisions and invalid states at database level", async () => {
    await expect(prisma.$executeRaw`INSERT INTO owner_assistant_links (id, owner_id, assistant_id, status, revision)
      VALUES (${links[4]}::uuid, ${users[0]}::uuid, ${users[0]}::uuid, 'ACTIVE', 1)`).rejects.toThrow();
    await expect(prisma.$executeRaw`INSERT INTO owner_assistant_links (id, owner_id, assistant_id, status, revision)
      VALUES (${links[4]}::uuid, ${users[1]}::uuid, ${users[2]}::uuid, 'ACTIVE', 0)`).rejects.toThrow();
    await expect(prisma.$executeRaw`INSERT INTO owner_assistant_links (id, owner_id, assistant_id, status, revision)
      VALUES (${links[4]}::uuid, ${users[1]}::uuid, ${users[2]}::uuid, 'INVALID', 1)`).rejects.toThrow();
  });

  it("requires a single revision increment and preserves link identity", async () => {
    const link = await prisma.ownerAssistantLink.findFirstOrThrow({
      where: { ownerId: users[0], assistantId: users[1] },
    });
    await expect(
      prisma.ownerAssistantLink.update({
        where: { id: link.id },
        data: { status: "REVOKED" },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.ownerAssistantLink.update({
        where: { id: link.id },
        data: { revision: 3 },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.ownerAssistantLink.update({
        where: { id: link.id },
        data: { assistantId: users[2], revision: 2 },
      }),
    ).rejects.toThrow();
    for (const data of [{ id: randomUUID() }, { ownerId: users[3] }]) {
      await expect(
        prisma.ownerAssistantLink.update({
          where: { id: link.id },
          data: { ...data, revision: 2 },
        }),
      ).rejects.toThrow();
      expect(
        await prisma.ownerAssistantLink.findUnique({ where: { id: link.id } }),
      ).toEqual(link);
    }
    const updated = await prisma.ownerAssistantLink.update({
      where: { id: link.id },
      data: { status: "REVOKED", revision: 2 },
    });
    expect(updated).toMatchObject({ status: "REVOKED", revision: 2 });
  });

  it("restricts changing either referenced user's identifier", async () => {
    const accountIds = [randomUUID(), randomUUID()];
    const linkId = randomUUID();
    try {
      await prisma.user.createMany({
        data: accountIds.map((id) => ({ id })),
      });
      await prisma.ownerAssistantLink.create({
        data: {
          id: linkId,
          ownerId: accountIds[0],
          assistantId: accountIds[1],
          ...initial,
        },
      });
      for (const id of accountIds) {
        await expect(
          prisma.user.update({ where: { id }, data: { id: randomUUID() } }),
        ).rejects.toMatchObject({ code: "P2003" });
        expect(
          await prisma.user.findUnique({ where: { id }, select: { id: true } }),
        ).toEqual({ id });
      }
    } finally {
      await prisma.ownerAssistantLink.deleteMany({ where: { id: linkId } });
      await prisma.user.deleteMany({ where: { id: { in: accountIds } } });
    }
  });

  it("rolls back link creation after a failed transaction", async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.ownerAssistantLink.create({
          data: {
            id: links[5],
            ownerId: users[1],
            assistantId: users[2],
            ...initial,
          },
        });
        throw new Error("synthetic rollback");
      }),
    ).rejects.toThrow("synthetic rollback");
    expect(
      await prisma.ownerAssistantLink.findUnique({ where: { id: links[5] } }),
    ).toBeNull();
  });
});
