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
