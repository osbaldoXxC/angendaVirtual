import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, expect, it } from "vitest";
import { createAgendaCatalogService } from "../src/agenda-catalog.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1") {
  throw new Error("A synthetic database is required");
}
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
afterAll(() => prisma.$disconnect());

it("isolates catalogs and serializes equivalent names under current authorization", async () => {
  const ownerId = randomUUID();
  const assistantId = randomUUID();
  const strangerId = randomUUID();
  const calendarId = randomUUID();
  const otherCalendarId = randomUUID();
  const linkId = randomUUID();
  const now = new Date("2026-12-07T12:00:00Z");
  const tokens = await prisma.$transaction(async (tx) => {
    await tx.user.createMany({
      data: [ownerId, assistantId, strangerId].map((id) => ({ id })),
    });
    await tx.calendar.createMany({
      data: [
        { id: calendarId, ownerId },
        { id: otherCalendarId, ownerId: strangerId },
      ],
    });
    await tx.ownerAssistantLink.create({
      data: { id: linkId, ownerId, assistantId, status: "ACTIVE", revision: 1 },
    });
    const tokens = [];
    for (const userId of [ownerId, assistantId, strangerId]) {
      const session = await issueAuthenticatedSession(tx, userId, null, now);
      if (session.status !== "issued")
        throw new Error("Synthetic session was not issued");
      tokens.push(session.accessToken);
    }
    return tokens;
  });
  const [ownerToken, assistantToken, strangerToken] = tokens;
  let protectedWrite = false;
  const service = createAgendaCatalogService({
    prisma,
    clock: () => now,
    isWriteProtected: async () => protectedWrite,
    isCategoryColorAllowed: (color) => color === "fixture-color",
  });
  const category = {
    kind: "CATEGORY",
    name: "Consulta",
    color: "fixture-color",
  };
  expect(await service.create(ownerToken, calendarId, category)).toEqual({
    status: "write-unavailable",
  });
  protectedWrite = true;
  expect(await service.create(assistantToken, calendarId, category)).toEqual({
    status: "not-found",
  });
  expect(await service.list(strangerToken, calendarId, "CATEGORY")).toEqual({
    status: "not-found",
  });
  const creations = await Promise.all([
    service.create(ownerToken, calendarId, category),
    service.create(ownerToken, calendarId, { ...category, name: "CONSULTA" }),
  ]);
  expect(creations.map(({ status }) => status).sort()).toEqual([
    "created",
    "duplicate-name",
  ]);
  expect(
    await service.create(strangerToken, otherCalendarId, category),
  ).toMatchObject({
    status: "created",
  });
  expect(
    await service.list(assistantToken, calendarId, "CATEGORY"),
  ).toMatchObject({
    status: "ok",
    entries: [{ kind: "CATEGORY", color: category.color, revision: 1 }],
  });

  const modality = { kind: "MODALITY", name: "Modalidad ficticia" };
  expect(
    await service.create(assistantToken, calendarId, modality),
  ).toMatchObject({
    status: "created",
  });
  expect(
    await prisma.agendaCatalogChange.findMany({
      where: { calendarId, actorId: assistantId },
      select: { linkId: true, linkRevision: true },
    }),
  ).toEqual([{ linkId, linkRevision: 1 }]);

  await prisma.ownerAssistantLink.update({
    where: { id: linkId },
    data: { status: "REVOKED", revision: 2 },
  });
  expect(await service.list(assistantToken, calendarId, "CATEGORY")).toEqual({
    status: "not-found",
  });
  expect(await service.create(assistantToken, calendarId, modality)).toEqual({
    status: "not-found",
  });
});

it("rolls back catalog creation when the session expires before the audit completes", async () => {
  const ownerId = randomUUID();
  const calendarId = randomUUID();
  const now = new Date("2026-12-07T12:00:00Z");
  const session = await prisma.$transaction(async (tx) => {
    await tx.user.create({ data: { id: ownerId } });
    await tx.calendar.create({ data: { id: calendarId, ownerId } });
    return issueAuthenticatedSession(tx, ownerId, null, now);
  });
  if (session.status !== "issued")
    throw new Error("Synthetic session was not issued");

  let reads = 0;
  const service = createAgendaCatalogService({
    prisma,
    clock: () => {
      reads += 1;
      return reads < 3 ? now : new Date(now.getTime() + 15 * 60 * 1000);
    },
    isWriteProtected: async () => true,
    isCategoryColorAllowed: () => true,
  });
  const result = await service.create(session.accessToken, calendarId, {
    kind: "CATEGORY",
    name: "Prueba de vencimiento",
    color: "fixture-color",
  });
  expect(result).toEqual({ status: "unauthorized" });
  expect(await prisma.agendaCatalogEntry.count({ where: { calendarId } })).toBe(
    0,
  );
  expect(
    await prisma.agendaCatalogChange.count({ where: { calendarId } }),
  ).toBe(0);
});
