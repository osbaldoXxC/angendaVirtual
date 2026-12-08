import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, expect, it } from "vitest";
import { createAgendaCatalogService } from "../src/agenda-catalog.js";
import { createManualAgendaService } from "../src/manual-agenda.js";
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
  const createdModality = await service.create(
    assistantToken,
    calendarId,
    modality,
  );
  if (createdModality.status !== "created")
    throw new Error("Modality creation failed");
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
  expect(
    await service.renameModality(
      assistantToken,
      calendarId,
      createdModality.entry.id,
      {
        name: "Denegada",
        revision: 1,
      },
    ),
  ).toEqual({ status: "not-found" });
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
      return reads < 4 ? now : new Date(now.getTime() + 15 * 60 * 1000);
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

it("limits each owner's catalog and detects accent-equivalent names under concurrency", async () => {
  const ownerId = randomUUID();
  const calendarId = randomUUID();
  const now = new Date("2026-12-07T12:00:00Z");
  const sessions = await prisma.$transaction(async (tx) => {
    await tx.user.create({ data: { id: ownerId } });
    await tx.calendar.create({ data: { id: calendarId, ownerId } });
    const first = await issueAuthenticatedSession(tx, ownerId, null, now);
    const second = await issueAuthenticatedSession(tx, ownerId, null, now);
    return [first, second];
  });
  const [session, otherSession] = sessions;
  if (session.status !== "issued" || otherSession.status !== "issued")
    throw new Error("Synthetic session was not issued");

  const service = createAgendaCatalogService({
    prisma,
    clock: () => now,
    isWriteProtected: async () => true,
    isCategoryColorAllowed: () => true,
  });

  for (const kind of ["CATEGORY", "MODALITY"] as const) {
    const entry = (name: string) =>
      kind === "CATEGORY"
        ? { kind, name, color: "fixture-color" }
        : { kind, name };
    const equivalentNames = await Promise.all([
      service.create(session.accessToken, calendarId, entry("Médica")),
      service.create(
        otherSession.accessToken,
        calendarId,
        entry("ME\u0301DICA"),
      ),
    ]);
    expect(equivalentNames.map(({ status }) => status).sort()).toEqual([
      "created",
      "duplicate-name",
    ]);
    for (let index = 0; index < 8; index += 1) {
      expect(
        await service.create(
          session.accessToken,
          calendarId,
          entry(`Nombre ${index}`),
        ),
      ).toMatchObject({ status: "created" });
    }
    const results = await Promise.all(
      ["Última 1", "Última 2", "Última 3"].map((name, index) =>
        service.create(
          index === 1 ? otherSession.accessToken : session.accessToken,
          calendarId,
          entry(name),
        ),
      ),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([
      "created",
      "limit-reached",
      "limit-reached",
    ]);
    expect(
      await service.create(session.accessToken, calendarId, entry("medica")),
    ).toEqual({ status: "duplicate-name" });
    expect(
      await prisma.agendaCatalogEntry.count({ where: { calendarId, kind } }),
    ).toBe(10);
  }
});

it("renames modalities atomically while retaining their previous names", async () => {
  const now = new Date("2026-12-07T12:00:00Z");
  const ownerId = randomUUID();
  const calendarId = randomUUID();
  let writeProtected = true;
  const token = await prisma.$transaction(async (tx) => {
    await tx.user.create({ data: { id: ownerId } });
    await tx.calendar.create({ data: { id: calendarId, ownerId } });
    const session = await issueAuthenticatedSession(tx, ownerId, null, now);
    if (session.status !== "issued") throw new Error("Session issuance failed");
    return session.accessToken;
  });
  const service = createAgendaCatalogService({
    prisma,
    clock: () => now,
    isWriteProtected: async () => writeProtected,
    isCategoryColorAllowed: () => false,
  });
  const created = await service.create(token, calendarId, {
    kind: "MODALITY",
    name: "Primera",
  });
  if (created.status !== "created") throw new Error("Fixture creation failed");
  writeProtected = false;
  expect(
    await service.renameModality(token, calendarId, created.entry.id, {
      name: "Bloqueada",
      revision: 1,
    }),
  ).toEqual({ status: "write-unavailable" });
  writeProtected = true;
  const renamed = await service.renameModality(
    token,
    calendarId,
    created.entry.id,
    { name: "Segunda", revision: 1 },
  );
  expect(renamed).toMatchObject({
    status: "ok",
    entry: { name: "Segunda", revision: 2 },
  });
  expect(
    await service.renameModality(token, calendarId, created.entry.id, {
      name: "Tercera",
      revision: 1,
    }),
  ).toEqual({ status: "stale-revision" });
  const oldNames = await prisma.$queryRaw<
    Array<{ name: string; revision: number }>
  >`
    SELECT name, revision FROM agenda_catalog_name_history WHERE entry_id = ${created.entry.id}::uuid
  `;
  expect(oldNames).toEqual([{ name: "Primera", revision: 1 }]);
  expect(
    await prisma.agendaCatalogChange.count({
      where: { entryId: created.entry.id },
    }),
  ).toBe(2);
  const competingRenames = await Promise.all([
    service.renameModality(token, calendarId, created.entry.id, {
      name: "Tercera",
      revision: 2,
    }),
    service.renameModality(token, calendarId, created.entry.id, {
      name: "Cuarta",
      revision: 2,
    }),
  ]);
  expect(competingRenames.map((result) => result.status).sort()).toEqual([
    "ok",
    "stale-revision",
  ]);
  expect(
    await prisma.agendaCatalogChange.count({
      where: { entryId: created.entry.id },
    }),
  ).toBe(3);
  let clockReads = 0;
  const expiringService = createAgendaCatalogService({
    prisma,
    clock: () => {
      clockReads += 1;
      return clockReads < 5 ? now : new Date(now.getTime() + 15 * 60 * 1000);
    },
    isWriteProtected: async () => true,
    isCategoryColorAllowed: () => false,
  });
  const beforeExpiry = await prisma.agendaCatalogEntry.findUniqueOrThrow({
    where: { id: created.entry.id },
  });
  expect(
    await expiringService.renameModality(token, calendarId, created.entry.id, {
      name: "No debe guardarse",
      revision: beforeExpiry.revision,
    }),
  ).toEqual({ status: "unauthorized" });
  expect(
    await prisma.agendaCatalogEntry.findUniqueOrThrow({
      where: { id: created.entry.id },
    }),
  ).toEqual(beforeExpiry);
  expect(
    await prisma.agendaCatalogChange.count({
      where: { entryId: created.entry.id },
    }),
  ).toBe(3);
  const snapshots = await prisma.$queryRaw<Array<{ count: bigint }>>`
    SELECT count(*) FROM agenda_catalog_name_history WHERE entry_id = ${created.entry.id}::uuid
  `;
  expect(snapshots[0].count).toBe(2n);
});

it("retires catalogs without removing historical associations or reusing retired modality names", async () => {
  const now = new Date("2026-12-07T12:00:00Z");
  const [ownerId, assistantId, calendarId, eventId] = Array.from(
    { length: 4 },
    () => randomUUID(),
  );
  const tokens = await prisma.$transaction(async (tx) => {
    await tx.user.createMany({ data: [{ id: ownerId }, { id: assistantId }] });
    await tx.calendar.create({ data: { id: calendarId, ownerId } });
    await tx.ownerAssistantLink.create({
      data: {
        id: randomUUID(),
        ownerId,
        assistantId,
        status: "ACTIVE",
        revision: 1,
      },
    });
    const results = await Promise.all(
      [ownerId, assistantId].map((id) =>
        issueAuthenticatedSession(tx, id, null, now),
      ),
    );
    return results.map((result) => {
      if (result.status !== "issued") throw new Error("session");
      return result.accessToken;
    });
  });
  const service = createAgendaCatalogService({
    prisma,
    clock: () => now,
    isWriteProtected: async () => true,
    isCategoryColorAllowed: () => true,
  });
  const category = await service.create(tokens[0], calendarId, {
    kind: "CATEGORY",
    name: "Antigua",
    color: "blue",
  });
  const modality = await service.create(tokens[0], calendarId, {
    kind: "MODALITY",
    name: "Reserva",
  });
  if (category.status !== "created" || modality.status !== "created")
    throw new Error("catalog fixture");
  await prisma.event.create({
    data: {
      id: eventId,
      calendarId,
      createdById: ownerId,
      title: "Prueba",
      reason: "Prueba",
      location: "Prueba",
      address: "Prueba",
      visibility: "PRIVATE",
      timeKind: "TIMED",
      civilDate: now,
      timeZone: "America/Mexico_City",
      startsAt: new Date(now.getTime() + 3600000),
      endsAt: new Date(now.getTime() + 7200000),
    },
  });
  await prisma.eventCategory.create({
    data: { eventId, calendarId, categoryId: category.entry.id },
  });
  await expect(
    prisma.eventCategory.create({
      data: { eventId, calendarId, categoryId: modality.entry.id },
    }),
  ).rejects.toThrow();
  await expect(
    prisma.eventCategory.create({
      data: {
        eventId,
        calendarId,
        categoryId: modality.entry.id,
        categoryKind: "MODALITY",
      },
    }),
  ).rejects.toThrow();
  expect(
    await service.changeRetirement(
      tokens[1],
      calendarId,
      category.entry.id,
      "CATEGORY",
      1,
      "retire",
    ),
  ).toEqual({ status: "not-found" });
  expect(
    await service.changeRetirement(
      tokens[0],
      calendarId,
      category.entry.id,
      "CATEGORY",
      1,
      "retire",
    ),
  ).toEqual({ status: "active-associations" });
  await prisma.event.update({
    where: { id: eventId },
    data: { startsAt: new Date(now.getTime() - 7200000), endsAt: null },
  });
  expect(
    await service.changeRetirement(
      tokens[0],
      calendarId,
      category.entry.id,
      "CATEGORY",
      1,
      "retire",
    ),
  ).toEqual({ status: "active-associations" });
  await prisma.event.update({
    where: { id: eventId },
    data: {
      startsAt: new Date(now.getTime() - 7200000),
      endsAt: new Date(now.getTime() - 3600000),
    },
  });
  expect(
    await service.changeRetirement(
      tokens[0],
      calendarId,
      category.entry.id,
      "CATEGORY",
      1,
      "retire",
    ),
  ).toMatchObject({ status: "ok", entry: { revision: 2 } });
  expect(
    await service.list(tokens[0], calendarId, "CATEGORY", {
      includeRetired: "true",
    }),
  ).toMatchObject({ entries: [{ id: category.entry.id, revision: 2 }] });
  expect(
    await service.list(tokens[1], calendarId, "CATEGORY", {
      includeRetired: "true",
    }),
  ).toEqual({ status: "not-found" });
  expect(
    await prisma.eventCategory.count({
      where: { eventId, categoryId: category.entry.id },
    }),
  ).toBe(1);
  const agenda = createManualAgendaService({
    prisma,
    clock: () => now,
    isWriteProtected: async () => true,
    conflictConfirmationKey: new Uint8Array(32).fill(7),
  });
  expect(
    await agenda.setCategories(
      tokens[0],
      calendarId,
      { eventId, revision: 1 },
      { categoryIds: [category.entry.id] },
    ),
  ).toEqual({ status: "invalid-state" });
  const futureEvent = {
    title: "Otra cita",
    reason: "Prueba",
    location: "Prueba",
    address: "Prueba",
    visibility: "PRIVATE",
    timeKind: "DATE_ONLY",
    civilDate: "2026-12-09",
    timeZone: "America/Mexico_City",
  };
  const editable = await agenda.create(tokens[0], calendarId, futureEvent);
  if (editable.status !== "created") throw new Error("future event fixture");
  expect(
    await agenda.setCategories(
      tokens[0],
      calendarId,
      { eventId: editable.event.id, revision: 1 },
      { categoryIds: [category.entry.id] },
    ),
  ).toEqual({ status: "invalid" });
  expect(
    await agenda.create(tokens[0], calendarId, {
      ...futureEvent,
      categoryIds: [category.entry.id],
    }),
  ).toEqual({ status: "invalid" });
  expect(
    await service.create(tokens[0], calendarId, {
      kind: "CATEGORY",
      name: "ANTIGUA",
      color: "blue",
    }),
  ).toMatchObject({ status: "created" });
  expect(
    await service.changeRetirement(
      tokens[0],
      calendarId,
      category.entry.id,
      "CATEGORY",
      2,
      "restore",
    ),
  ).toEqual({ status: "duplicate-name" });
  expect(
    await service.changeRetirement(
      tokens[1],
      calendarId,
      modality.entry.id,
      "MODALITY",
      1,
      "retire",
    ),
  ).toMatchObject({ status: "ok" });
  expect(
    await service.create(tokens[0], calendarId, {
      kind: "MODALITY",
      name: "RESERVA",
    }),
  ).toEqual({ status: "duplicate-name" });
  expect(
    await service.changeRetirement(
      tokens[0],
      calendarId,
      modality.entry.id,
      "MODALITY",
      2,
      "restore",
    ),
  ).toMatchObject({ status: "ok", entry: { revision: 3 } });
});

it.each([
  {
    civilDate: "2026-03-08",
    startsAt: "2026-03-08T16:00:00Z",
    boundary: "2026-03-09T04:00:00Z",
  },
  {
    civilDate: "2026-11-01",
    startsAt: "2026-11-01T17:00:00Z",
    boundary: "2026-11-02T05:00:00Z",
  },
])(
  "retires an open-ended TIMED association after local day ends on $civilDate",
  async ({ civilDate, startsAt, boundary }) => {
    const ownerId = randomUUID();
    const calendarId = randomUUID();
    const eventId = randomUUID();
    const cutoff = new Date(boundary);
    let now = new Date(cutoff.getTime() - 1);
    const token = await prisma.$transaction(async (tx) => {
      await tx.user.create({ data: { id: ownerId } });
      await tx.calendar.create({ data: { id: calendarId, ownerId } });
      const session = await issueAuthenticatedSession(tx, ownerId, null, now);
      if (session.status !== "issued") throw new Error("session fixture");
      return session.accessToken;
    });
    const service = createAgendaCatalogService({
      prisma,
      clock: () => now,
      isWriteProtected: async () => true,
      isCategoryColorAllowed: () => true,
    });
    const category = await service.create(token, calendarId, {
      kind: "CATEGORY",
      name: "Prueba",
      color: "blue",
    });
    const modality = await service.create(token, calendarId, {
      kind: "MODALITY",
      name: "Modalidad",
    });
    if (category.status !== "created" || modality.status !== "created")
      throw new Error("catalog fixture");
    await prisma.event.create({
      data: {
        id: eventId,
        calendarId,
        createdById: ownerId,
        title: "Cita",
        reason: "Prueba",
        location: "Prueba",
        visibility: "PRIVATE",
        modality: "CUSTOM",
        customModalityId: modality.entry.id,
        customModalityKind: "MODALITY",
        customModalityName: modality.entry.name,
        timeKind: "TIMED",
        civilDate: new Date(`${civilDate}T00:00:00Z`),
        timeZone: "America/New_York",
        startsAt: new Date(startsAt),
        endsAt: null,
      },
    });
    await prisma.eventCategory.create({
      data: { eventId, calendarId, categoryId: category.entry.id },
    });

    for (const entry of [category.entry, modality.entry]) {
      expect(
        await service.changeRetirement(
          token,
          calendarId,
          entry.id,
          entry.kind,
          1,
          "retire",
        ),
      ).toEqual({ status: "active-associations" });
    }

    // The clock must be read after the operation obtains the calendar lock.
    const locked = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const holder = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM calendars WHERE id = ${calendarId}::uuid FOR UPDATE`;
      locked.resolve();
      await release.promise;
    });
    await locked.promise;
    const pending = service.changeRetirement(
      token,
      calendarId,
      category.entry.id,
      "CATEGORY",
      1,
      "retire",
    );
    try {
      let blocked = false;
      for (let attempt = 0; attempt < 100 && !blocked; attempt += 1) {
        await prisma.$executeRaw`SELECT pg_stat_clear_snapshot()`;
        const [state] = await prisma.$queryRaw<Array<{ blocked: boolean }>>`
          SELECT EXISTS (
            SELECT 1 FROM pg_stat_activity WHERE datname = current_database()
              AND wait_event_type = 'Lock'
              AND query LIKE '%SELECT owner_id FROM calendars%'
          ) AS blocked
        `;
        blocked = state.blocked;
        if (!blocked) await prisma.$executeRaw`SELECT pg_sleep(0.02)`;
      }
      expect(blocked).toBe(true);
      now = cutoff;
    } finally {
      release.resolve();
      await holder;
    }
    expect(await pending).toMatchObject({ status: "ok" });
    expect(
      await service.changeRetirement(
        token,
        calendarId,
        modality.entry.id,
        "MODALITY",
        1,
        "retire",
      ),
    ).toMatchObject({ status: "ok" });
    expect(
      await prisma.event.findUniqueOrThrow({
        where: { id: eventId },
        select: { endsAt: true, completedAt: true, customModalityId: true },
      }),
    ).toEqual({
      endsAt: null,
      completedAt: null,
      customModalityId: modality.entry.id,
    });
    expect(
      await prisma.eventCategory.count({
        where: { eventId, categoryId: category.entry.id },
      }),
    ).toBe(1);
  },
);

it("rolls back retirement on session expiry and serializes concurrent revisions", async () => {
  const now = new Date("2026-12-07T12:00:00Z");
  const ownerId = randomUUID(),
    calendarId = randomUUID();
  const token = await prisma.$transaction(async (tx) => {
    await tx.user.create({ data: { id: ownerId } });
    await tx.calendar.create({ data: { id: calendarId, ownerId } });
    const session = await issueAuthenticatedSession(tx, ownerId, null, now);
    if (session.status !== "issued") throw new Error("session");
    return session.accessToken;
  });
  const stable = createAgendaCatalogService({
    prisma,
    clock: () => now,
    isWriteProtected: async () => true,
    isCategoryColorAllowed: () => true,
  });
  const entry = await stable.create(token, calendarId, {
    kind: "MODALITY",
    name: "Prueba",
  });
  if (entry.status !== "created") throw new Error("fixture");
  let reads = 0;
  const expiring = createAgendaCatalogService({
    prisma,
    clock: () => (++reads < 5 ? now : new Date(now.getTime() + 15 * 60 * 1000)),
    isWriteProtected: async () => true,
    isCategoryColorAllowed: () => true,
  });
  expect(
    await expiring.changeRetirement(
      token,
      calendarId,
      entry.entry.id,
      "MODALITY",
      1,
      "retire",
    ),
  ).toEqual({ status: "unauthorized" });
  expect(
    await prisma.agendaCatalogEntry.findUnique({
      where: { id: entry.entry.id },
    }),
  ).toMatchObject({ revision: 1, retiredAt: null });
  expect(
    await prisma.agendaCatalogChange.count({
      where: { entryId: entry.entry.id },
    }),
  ).toBe(1);
  const results = await Promise.all([
    stable.changeRetirement(
      token,
      calendarId,
      entry.entry.id,
      "MODALITY",
      1,
      "retire",
    ),
    stable.changeRetirement(
      token,
      calendarId,
      entry.entry.id,
      "MODALITY",
      1,
      "retire",
    ),
  ]);
  expect(results.map((result) => result.status).sort()).toEqual([
    "ok",
    "stale-revision",
  ]);
  expect(
    await prisma.agendaCatalogChange.findUnique({
      where: { entryId_revision: { entryId: entry.entry.id, revision: 2 } },
    }),
  ).toMatchObject({ action: "RETIRED" });
});

it("renames categories only for their owner and preserves historical names", async () => {
  const now = new Date("2026-12-07T12:00:00Z");
  const ownerId = randomUUID();
  const assistantId = randomUUID();
  const calendarId = randomUUID();
  const tokens = await prisma.$transaction(async (tx) => {
    await tx.user.createMany({ data: [{ id: ownerId }, { id: assistantId }] });
    await tx.calendar.create({ data: { id: calendarId, ownerId } });
    await tx.ownerAssistantLink.create({
      data: {
        id: randomUUID(),
        ownerId,
        assistantId,
        status: "ACTIVE",
        revision: 1,
      },
    });
    const sessions = await Promise.all(
      [ownerId, assistantId].map((id) =>
        issueAuthenticatedSession(tx, id, null, now),
      ),
    );
    return sessions.map((session) => {
      if (session.status !== "issued") throw new Error("session fixture");
      return session.accessToken;
    });
  });
  let protectedWrite = true;
  const service = createAgendaCatalogService({
    prisma,
    clock: () => now,
    isWriteProtected: async () => protectedWrite,
    isCategoryColorAllowed: () => true,
  });
  const first = await service.create(tokens[0], calendarId, {
    kind: "CATEGORY",
    name: "Original",
    color: "test",
  });
  const second = await service.create(tokens[0], calendarId, {
    kind: "CATEGORY",
    name: "Médica",
    color: "test",
  });
  if (first.status !== "created" || second.status !== "created")
    throw new Error("category fixture");
  expect(
    await service.renameCategory(tokens[1], calendarId, first.entry.id, {
      name: "Ajena",
      revision: 1,
    }),
  ).toEqual({ status: "not-found" });
  expect(
    await service.renameCategory(tokens[0], calendarId, first.entry.id, {
      name: "medica",
      revision: 1,
    }),
  ).toEqual({ status: "duplicate-name" });
  protectedWrite = false;
  expect(
    await service.renameCategory(tokens[0], calendarId, first.entry.id, {
      name: "Bloqueada",
      revision: 1,
    }),
  ).toEqual({ status: "write-unavailable" });
  protectedWrite = true;
  const competing = await Promise.all([
    service.renameCategory(tokens[0], calendarId, first.entry.id, {
      name: "Actual",
      revision: 1,
    }),
    service.renameCategory(tokens[0], calendarId, first.entry.id, {
      name: "Alterna",
      revision: 1,
    }),
  ]);
  expect(competing.map((result) => result.status).sort()).toEqual([
    "ok",
    "stale-revision",
  ]);
  const history = await prisma.$queryRaw<
    Array<{ name: string; revision: number }>
  >`SELECT name, revision FROM agenda_catalog_name_history WHERE entry_id = ${first.entry.id}::uuid`;
  expect(history).toEqual([{ name: "Original", revision: 1 }]);
});
