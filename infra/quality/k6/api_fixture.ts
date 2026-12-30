/** I02 laboratory only: run against an identified disposable synthetic cluster. */
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import express from "express";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { createOwnedAgendaRouter } from "../../../apps/backend/src/owned-agenda-http.js";
import { createOwnedAppointmentSearchRouter } from "../../../apps/backend/src/owned-appointment-search-http.js";
import { createTolerantSearchRouter } from "../../../apps/backend/src/tolerant-search-http.js";
import { issueAuthenticatedSession } from "../../../apps/backend/src/session-tokens.js";

const dsn = process.env.DATABASE_URL;
const expectedCluster = process.env.AGENDA_SYNTHETIC_CLUSTER_ID;
const portText = process.env.I02_FIXTURE_PORT;
if (
  process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1" ||
  !dsn ||
  !expectedCluster ||
  !/^\d+$/.test(expectedCluster) ||
  !portText ||
  !/^[1-9]\d{0,4}$/.test(portText) ||
  Number(portText) > 65535
)
  throw new Error(
    "Missing synthetic database opt-in, cluster ID or fixture port",
  );
const url = new URL(dsn);
if (
  !["postgres:", "postgresql:"].includes(url.protocol) ||
  url.hostname !== "127.0.0.1" ||
  !url.port ||
  url.pathname !== "/agenda_test" ||
  decodeURIComponent(url.username) !== "agenda_test" ||
  url.search ||
  url.hash
)
  throw new Error(
    "Only the dedicated literal loopback agenda_test database is allowed",
  );
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: dsn }),
});
const origin = "https://agenda.example.invalid";
const now = new Date();
const owners: Array<{
  userId: string;
  calendarId: string;
  appointmentId: string;
  token: string;
}> = [];
let api: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
let adapter: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
const close = (server: typeof api) =>
  server &&
  new Promise<void>((resolve, reject) =>
    server.close((e) => (e ? reject(e) : resolve())),
  );
async function cleanup() {
  await close(adapter);
  await close(api);
  for (const { userId, calendarId, appointmentId } of owners) {
    await db.timedAppointment.deleteMany({
      where: { id: appointmentId, ownerId: userId },
    });
    await db.refreshToken.deleteMany({ where: { session: { userId } } });
    await db.authSession.deleteMany({ where: { userId } });
    await db.calendar.deleteMany({
      where: { id: calendarId, ownerId: userId },
    });
    await db.user.deleteMany({ where: { id: userId } });
  }
  await db.$disconnect();
}
try {
  const [identity] = await db.$queryRaw<
    Array<{ system_id: string; db: string; role: string }>
  >`SELECT system_identifier::text AS system_id, current_database() AS db, current_user AS role FROM pg_control_system()`;
  if (
    !identity ||
    identity.system_id !== expectedCluster ||
    identity.db !== "agenda_test" ||
    identity.role !== "agenda_test"
  )
    throw new Error("Disposable cluster handshake failed");
  for (let index = 1; index <= 10; index++) {
    const userId = randomUUID(),
      calendarId = randomUUID(),
      appointmentId = randomUUID();
    const token = await db.$transaction(async (tx) => {
      await tx.user.create({
        data: { id: userId, calendar: { create: { id: calendarId } } },
      });
      await tx.timedAppointment.create({
        data: {
          id: appointmentId,
          ownerId: userId,
          calendarId,
          createdAt: now,
          startsAt: new Date(now.getTime() + 86400000),
          timeZone: "UTC",
          title: `Fixture ${index}`,
          reason: "Synthetic",
          place: "Local",
          modality: "VIRTUAL",
          priority: "NORMAL",
          visibility: "PRIVATE",
        },
      });
      const session = await issueAuthenticatedSession(tx, userId, null, now);
      if (session.status !== "issued")
        throw new Error("Synthetic session failed");
      return session.accessToken;
    });
    owners.push({ userId, calendarId, appointmentId, token });
  }
  const app = express();
  const dependencies = {
    prisma: db,
    clock: () => now,
    channel: { kind: "web", origin } as const,
  };
  app.use("/api/v1/appointments", createOwnedAgendaRouter(dependencies));
  app.use(
    "/api/v1/appointment-search/tolerant",
    createTolerantSearchRouter(dependencies),
  );
  app.use(
    "/api/v1/appointment-search",
    createOwnedAppointmentSearchRouter(dependencies),
  );
  api = app.listen(0, "127.0.0.1");
  await once(api, "listening");
  const address = api.address();
  if (!address || typeof address === "string")
    throw new Error("Invalid API listener");
  const apiBase = `http://127.0.0.1:${address.port}`;
  const fixture = express();
  fixture.get("/__i02_api__/identity", (_req, res) =>
    res.type("text/plain").send("agenda-i02-api-synthetic-v2"),
  );
  fixture.get("/__i02_api__/:vu/:operation", async (req, res) => {
    const vu = req.params.vu;
    const operation = req.params.operation;
    if (
      !/^(?:[1-9]|10)$/.test(vu) ||
      !["list", "mine", "search", "tolerant"].includes(operation) ||
      Object.keys(req.query).length !== 0
    ) {
      res.sendStatus(404);
      return;
    }
    const owner = owners[Number(vu) - 1];
    const paths = {
      list: "/api/v1/appointments/list",
      mine: "/api/v1/appointments/mine",
      search: "/api/v1/appointment-search/",
      tolerant: "/api/v1/appointment-search/tolerant/",
    };
    const parameters = {
      list: { limit: 10 },
      mine: undefined,
      search: { type: "TIMED", text: "Fixture" },
      tolerant: { type: "TIMED", text: "Fixtuer", maxEdits: 2 },
    };
    const path = paths[operation as keyof typeof paths];
    const request = parameters[operation as keyof typeof parameters];
    try {
      const response = await fetch(apiBase + path, {
        method: request ? "POST" : "GET",
        headers: {
          Origin: origin,
          Cookie: `__Host-agenda_access=${owner.token}`,
          ...(request
            ? { "Content-Type": "application/json", "X-Agenda-CSRF": "1" }
            : {}),
        },
        ...(request ? { body: JSON.stringify(request) } : {}),
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
      if (response.status !== 200) {
        console.error(`I02_FIXTURE_API_STATUS ${operation} ${response.status}`);
        throw new Error("API read failed");
      }
      const body = (await response.json()) as {
        calendarId?: string;
        items?: Array<{ id: string }>;
      };
      if (
        ((operation === "mine" || operation === "list") &&
          body.calendarId !== owner.calendarId) ||
        (operation !== "mine" &&
          (body.items?.length !== 1 ||
            body.items[0].id !== owner.appointmentId))
      )
        throw new Error("Synthetic owner isolation failed");
      res.json({ synthetic: true, operation, vu: Number(vu) });
    } catch {
      res.status(502).json({ synthetic: true, error: "fixture_read_failed" });
    }
  });
  adapter = fixture.listen(Number(portText), "127.0.0.1");
  await once(adapter, "listening");
  console.log(`I02_FIXTURE_READY port=${portText} owners=10`);
  await new Promise<void>((resolve) => {
    process.once("SIGINT", resolve);
    process.once("SIGTERM", resolve);
  });
} finally {
  await cleanup();
}
