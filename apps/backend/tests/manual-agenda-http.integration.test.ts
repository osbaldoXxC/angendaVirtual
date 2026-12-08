import { randomBytes, randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, expect, it } from "vitest";
import { createManualAgendaHttpApp } from "../src/manual-agenda-http.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1") {
  throw new Error("A synthetic database is required");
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
afterAll(() => prisma.$disconnect());

const now = new Date("2026-12-07T12:00:00Z");
const origin = "https://app.example.test";
const event = {
  title: "Cita ficticia",
  reason: "Seguimiento",
  location: "Sala de pruebas",
  modality: "VIRTUAL",
  visibility: "PRIVATE",
  civilDate: "2026-12-08",
  timeZone: "America/Mexico_City",
  timeKind: "DATE_ONLY",
};

async function serve(
  transport: Parameters<typeof createManualAgendaHttpApp>[0]["transport"],
) {
  const app = createManualAgendaHttpApp({
    prisma,
    clock: () => now,
    isWriteProtected: async () => true,
    conflictConfirmationKey: randomBytes(32),
    transport,
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("No test address");
  return {
    base: "http://127.0.0.1:" + address.port + "/api/v1",
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

function mobileRequest(
  url: string,
  headers: Record<string, string>,
  method = "GET",
) {
  return new Promise<{ status: number | undefined; body: string }>(
    (resolve, reject) => {
      const request = httpRequest(url, { headers, method }, (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          body += chunk;
        });
        response.on("error", reject);
        response.on("end", () =>
          resolve({ status: response.statusCode, body }),
        );
      });
      request.on("error", reject);
      request.end();
    },
  );
}

it("limits deleted events and historical snapshots to the original owner", async () => {
  const [ownerId, assistantId, strangerId, calendarId, eventId] = Array.from(
    { length: 5 },
    () => randomUUID(),
  );
  const tokens = await prisma.$transaction(async (tx) => {
    await tx.user.createMany({
      data: [ownerId, assistantId, strangerId].map((id) => ({ id })),
    });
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
    await tx.event.create({
      data: {
        id: eventId,
        calendarId,
        createdById: ownerId,
        title: "Cita eliminada",
        reason: "Razón ficticia",
        location: "Lugar ficticio",
        address: "Dirección ficticia",
        visibility: "PRIVATE",
        timeKind: "DATE_ONLY",
        civilDate: now,
        timeZone: "America/Mexico_City",
        deletedAt: now,
      },
    });
    await tx.eventRevisionSnapshot.create({
      data: {
        eventId,
        revision: 1,
        content: { title: "Contenido anterior privado" },
      },
    });
    const issued = [];
    for (const id of [ownerId, assistantId, strangerId]) {
      const session = await issueAuthenticatedSession(tx, id, null, now);
      if (session.status !== "issued")
        throw new Error("Synthetic session issuance failed");
      issued.push(session.accessToken);
    }
    return issued;
  });
  const mobile = await serve({ kind: "mobile" });
  const deletedUrl = `${mobile.base}/calendars/${calendarId}/deleted-events`;
  const historyUrl = `${mobile.base}/calendars/${calendarId}/events/${eventId}/history`;
  const headers = (token: string) => ({ Authorization: `Bearer ${token}` });
  try {
    const deleted = await mobileRequest(deletedUrl, headers(tokens[0]));
    expect(deleted.status).toBe(200);
    expect(
      (await mobileRequest(deletedUrl + "?page=1", headers(tokens[0]))).status,
    ).toBe(200);
    expect(
      (await mobileRequest(deletedUrl + "?page=0", headers(tokens[0]))).status,
    ).toBe(400);
    expect(JSON.parse(deleted.body).events).toMatchObject([{ id: eventId }]);
    const history = await mobileRequest(historyUrl, headers(tokens[0]));
    expect(history.status).toBe(200);
    expect(
      (await mobileRequest(historyUrl + "?page=1", headers(tokens[0]))).status,
    ).toBe(200);
    expect(
      (await mobileRequest(historyUrl + "?pageSize=101", headers(tokens[0])))
        .status,
    ).toBe(400);
    expect(JSON.parse(history.body).history).toEqual([
      { revision: 1, content: { title: "Contenido anterior privado" } },
    ]);
    for (const token of tokens.slice(1)) {
      expect((await mobileRequest(deletedUrl, headers(token))).status).toBe(
        404,
      );
      expect((await mobileRequest(historyUrl, headers(token))).status).toBe(
        404,
      );
    }
    // Resharing does not grant access to snapshots from a private period.
    await prisma.event.update({
      where: { id: eventId },
      data: { visibility: "SHARED", deletedAt: null },
    });
    const assistantHistory = await mobileRequest(
      historyUrl,
      headers(tokens[1]),
    );
    expect(assistantHistory.status).toBe(200);
    expect(JSON.parse(assistantHistory.body).history).toEqual([]);
    const ownerHistoryAfterSharing = await mobileRequest(
      historyUrl,
      headers(tokens[0]),
    );
    expect(JSON.parse(ownerHistoryAfterSharing.body).history).toEqual([
      { revision: 1, content: { title: "Contenido anterior privado" } },
    ]);
    expect((await mobileRequest(historyUrl, {})).status).toBe(401);
    const link = await prisma.ownerAssistantLink.findFirstOrThrow({
      where: { ownerId, assistantId },
    });
    await prisma.ownerAssistantLink.update({
      where: { id: link.id },
      data: { status: "REVOKED", revision: 2 },
    });
    expect((await mobileRequest(historyUrl, headers(tokens[1]))).status).toBe(
      404,
    );
  } finally {
    await mobile.close();
  }
});

it("limits shared history to revisions produced during the current link", async () => {
  const [ownerId, assistantId, calendarId, eventId, linkId] = Array.from(
    { length: 5 },
    () => randomUUID(),
  );
  const token = await prisma.$transaction(async (tx) => {
    await tx.user.createMany({ data: [{ id: ownerId }, { id: assistantId }] });
    await tx.calendar.create({ data: { id: calendarId, ownerId } });
    await tx.ownerAssistantLink.create({
      data: { id: linkId, ownerId, assistantId, status: "ACTIVE", revision: 1 },
    });
    await tx.event.create({
      data: {
        id: eventId,
        calendarId,
        createdById: ownerId,
        ...event,
        visibility: "SHARED",
        civilDate: now,
      },
    });
    await tx.eventRevisionSnapshot.create({
      data: { eventId, revision: 1, content: { title: "Compartida" } },
    });
    await tx.event.update({ where: { id: eventId }, data: { revision: 2 } });
    const session = await issueAuthenticatedSession(tx, assistantId, null, now);
    if (session.status !== "issued")
      throw new Error("Synthetic session issuance failed");
    return session.accessToken;
  });
  const mobile = await serve({ kind: "mobile" });
  const url = `${mobile.base}/calendars/${calendarId}/events/${eventId}/history`;
  const headers = { Authorization: `Bearer ${token}` };
  try {
    expect(
      JSON.parse((await mobileRequest(url, headers)).body).history,
    ).toEqual([{ revision: 1, content: { title: "Compartida" } }]);
    let concurrentRead:
      Promise<Awaited<ReturnType<typeof mobileRequest>>> | undefined;
    await prisma.$transaction(async (tx) => {
      await tx.ownerAssistantLink.update({
        where: { id: linkId },
        data: { status: "REVOKED", revision: 2 },
      });
      concurrentRead = mobileRequest(url, headers);
      let blocked = false;
      for (let attempt = 0; attempt < 100 && !blocked; attempt += 1) {
        await tx.$executeRaw`SELECT pg_stat_clear_snapshot()`;
        const rows = await tx.$queryRaw<Array<{ blocked: boolean }>>`
          SELECT EXISTS (
            SELECT 1 FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'
              AND query LIKE '%SELECT id, revision FROM owner_assistant_links%'
          ) AS blocked
        `;
        blocked = rows[0].blocked;
        if (!blocked) await tx.$executeRaw`SELECT pg_sleep(0.02)`;
      }
      expect(blocked).toBe(true);
    });
    expect((await concurrentRead)?.status).toBe(404);
    expect((await mobileRequest(url, headers)).status).toBe(404);
    await prisma.ownerAssistantLink.update({
      where: { id: linkId },
      data: { status: "ACTIVE", revision: 3 },
    });
    expect(
      JSON.parse((await mobileRequest(url, headers)).body).history,
    ).toEqual([]);
    await prisma.event.update({
      where: { id: eventId },
      data: { revision: 3 },
    });
    await prisma.eventRevisionSnapshot.create({
      data: { eventId, revision: 3, content: { title: "Nuevo vínculo" } },
    });
    expect(
      JSON.parse((await mobileRequest(url, headers)).body).history,
    ).toEqual([{ revision: 3, content: { title: "Nuevo vínculo" } }]);
    await prisma.event.update({
      where: { id: eventId },
      data: { visibility: "PRIVATE", revision: 4 },
    });
    await prisma.event.update({
      where: { id: eventId },
      data: { visibility: "SHARED", revision: 5 },
    });
    expect(
      JSON.parse((await mobileRequest(url, headers)).body).history,
    ).toEqual([]);
  } finally {
    await mobile.close();
  }
});

it("requires authorized agenda scope, a session-bound web proof, and current event revision", async () => {
  const [ownerId, otherId, calendarId] = [
    randomUUID(),
    randomUUID(),
    randomUUID(),
  ];
  const [ownerToken, secondOwnerToken, otherToken] = await prisma.$transaction(
    async (tx) => {
      await tx.user.createMany({ data: [{ id: ownerId }, { id: otherId }] });
      await tx.calendar.create({ data: { id: calendarId, ownerId } });
      const sessions = [];
      for (const userId of [ownerId, ownerId, otherId]) {
        const session = await issueAuthenticatedSession(tx, userId, null, now);
        if (session.status !== "issued")
          throw new Error("Synthetic session issuance failed");
        sessions.push(session.accessToken);
      }
      return sessions;
    },
  );

  const web = await serve({ kind: "web", origin, csrfKey: randomBytes(32) });
  const mobile = await serve({ kind: "mobile" });
  const path = "/calendars/" + calendarId + "/events";
  const webUrl = web.base + path;
  const webHeaders = {
    Origin: origin,
    Cookie: "__Host-agenda_access=" + ownerToken,
  };

  try {
    const preflight = await fetch(webUrl, {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type,x-agenda-csrf",
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe(origin);
    const missing = await fetch(webUrl, { headers: { Origin: origin } });
    expect(missing.status).toBe(401);
    const personal = await fetch(webUrl, { headers: webHeaders });
    expect(personal.status).toBe(200);
    expect(personal.headers.get("cache-control")).toBe("no-store");
    expect(personal.headers.get("access-control-expose-headers")).toBe(
      "X-Agenda-CSRF",
    );
    const csrf = personal.headers.get("x-agenda-csrf");
    if (!csrf) throw new Error("No synthetic CSRF proof");

    const writeHeaders = { ...webHeaders, "Content-Type": "application/json" };
    const send = (headers: Record<string, string>) =>
      fetch(webUrl, {
        method: "POST",
        headers,
        body: JSON.stringify(event),
      });
    expect((await send(writeHeaders)).status).toBe(403);
    expect(
      (
        await send({
          ...writeHeaders,
          Cookie: "__Host-agenda_access=" + secondOwnerToken,
          "X-Agenda-CSRF": csrf,
        })
      ).status,
    ).toBe(403);
    expect(await prisma.event.count({ where: { calendarId } })).toBe(0);

    const created = await send({ ...writeHeaders, "X-Agenda-CSRF": csrf });
    expect(created.status).toBe(201);
    const {
      event: { id },
    } = await created.json();
    const mobileUrl = mobile.base + path;
    const personalBearer = { Authorization: "Bearer " + ownerToken };
    const otherBearer = { Authorization: "Bearer " + otherToken };
    expect((await mobileRequest(mobileUrl, otherBearer)).status).toBe(404);
    expect(
      (await mobileRequest(mobileUrl, { ...personalBearer, Origin: origin }))
        .status,
    ).toBe(403);
    const filtered = await mobileRequest(
      mobileUrl + "?text=" + encodeURIComponent(event.title),
      personalBearer,
    );
    expect(filtered.status).toBe(200);
    expect(JSON.parse(filtered.body)).toEqual({
      events: [expect.objectContaining({ id })],
    });
    const item = mobileUrl + "/" + id;
    await prisma.ownerAssistantLink.create({
      data: {
        id: randomUUID(),
        ownerId,
        assistantId: otherId,
        status: "ACTIVE",
        revision: 1,
      },
    });
    expect((await mobileRequest(item, personalBearer)).status).toBe(200);
    expect((await mobileRequest(item, otherBearer)).status).toBe(404);
    expect((await mobileRequest(item, personalBearer, "DELETE")).status).toBe(
      428,
    );
    expect(
      (
        await mobileRequest(
          item,
          { ...otherBearer, "If-Match": '"1"' },
          "DELETE",
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await mobileRequest(
          item,
          { ...personalBearer, "If-Match": '"2"' },
          "DELETE",
        )
      ).status,
    ).toBe(412);
    expect(
      (
        await mobileRequest(
          item,
          { ...personalBearer, "If-Match": '"1"' },
          "DELETE",
        )
      ).status,
    ).toBe(200);
  } finally {
    await Promise.all([web.close(), mobile.close()]);
  }
});
