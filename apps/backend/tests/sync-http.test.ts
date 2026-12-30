import type { PrismaClient } from "@prisma/client";
import express from "express";
import { once } from "node:events";
import { request } from "node:http";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createApplicationHttpApp } from "../src/application-http.js";
import { assignAppointment } from "../src/appointment-assignments.js";
import { createAppointmentChangeRequest } from "../src/appointment-change-requests.js";
import { authenticateAccessToken } from "../src/session-tokens.js";
import { createSyncRouter } from "../src/sync-http.js";
import { createOwnedTimedAppointment } from "../src/timed-appointment-service.js";

vi.mock("../src/identity-http.js", () => ({
  createIdentityHttpApp: () => express.Router(),
}));
vi.mock("../src/session-tokens.js", async (original) => ({
  ...(await original<typeof import("../src/session-tokens.js")>()),
  authenticateAccessToken: vi.fn(),
}));
vi.mock("../src/timed-appointment-service.js", async (original) => ({
  ...(await original<typeof import("../src/timed-appointment-service.js")>()),
  createOwnedTimedAppointment: vi.fn(),
}));
vi.mock("../src/appointment-assignments.js", async (original) => ({
  ...(await original<typeof import("../src/appointment-assignments.js")>()),
  assignAppointment: vi.fn(),
}));
vi.mock("../src/appointment-change-requests.js", async (original) => ({
  ...(await original<typeof import("../src/appointment-change-requests.js")>()),
  createAppointmentChangeRequest: vi.fn(),
}));

const origin = "https://agenda.example.invalid";
const actorId = "00000000-0000-4000-8000-000000000010";
const sessionId = "00000000-0000-4000-8000-000000000011";
const opId = "00000000-0000-4000-8000-000000000001";
const token = "A".repeat(43);
const authenticate = vi.mocked(authenticateAccessToken);
const createAppointment = vi.mocked(createOwnedTimedAppointment);
const assign = vi.mocked(assignAppointment);
const changeRequest = vi.mocked(createAppointmentChangeRequest);

const createTimed = {
  operations: [
    {
      opId,
      action: "createTimed",
      payload: {
        calendarId: "00000000-0000-4000-8000-000000000012",
        title: "Cita sintética",
        reason: "Verificación local",
        place: "Laboratorio",
        address: "Calle ficticia",
        modality: "IN_PERSON",
        visibility: "PRIVATE",
        timeZone: "UTC",
        startsAt: "2026-12-19T10:00:00Z",
      },
    },
  ],
};

let server: ReturnType<ReturnType<typeof express>["listen"]>;
let url: string;

beforeAll(async () => {
  const prisma = {
    $transaction: (callback: (tx: object) => unknown) => callback({}),
  } as unknown as PrismaClient;
  const app = express();
  app.use(
    "/api/v1/sync",
    createSyncRouter({
      prisma,
      clock: () => new Date(),
      channel: { kind: "web", origin },
    }),
  );
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Invalid test listener");
  url = `http://127.0.0.1:${address.port}/api/v1/sync/operations`;
});

afterAll(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

beforeEach(() => {
  authenticate.mockReset();
  createAppointment.mockReset();
  assign.mockReset();
  changeRequest.mockReset();
});

function send(headers: Record<string, string>, body: unknown = createTimed) {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

describe("sync HTTP boundary", () => {
  it("rejects a web POST without CSRF before authenticating or dispatching", async () => {
    const response = await send({
      Origin: origin,
      Cookie: `__Host-agenda_access=${token}`,
    });
    expect(response.status).toBe(403);
    expect(authenticate).not.toHaveBeenCalled();
    expect(createAppointment).not.toHaveBeenCalled();
  });

  it("rejects a missing or invalid session even for an approval-only batch", async () => {
    authenticate.mockResolvedValue(null);
    const body = {
      operations: [{ opId, action: "prepareApproval", payload: {} }],
    };
    const headers = { Origin: origin, "X-Agenda-CSRF": "1" };
    const missing = await send(headers, body);
    const invalid = await send(
      { ...headers, Cookie: `__Host-agenda_access=${token}` },
      body,
    );
    expect(missing.status).toBe(401);
    expect(invalid.status).toBe(401);
    expect(createAppointment).not.toHaveBeenCalled();
  });

  it("returns a neutral rejection from the authoritative service", async () => {
    authenticate.mockResolvedValue({ userId: actorId, sessionId });
    createAppointment.mockResolvedValue({ status: "calendar-not-found" });
    const response = await send({
      Origin: origin,
      "X-Agenda-CSRF": "1",
      Cookie: `__Host-agenda_access=${token}`,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      results: [{ opId, status: "rejected", code: "NOT_AVAILABLE" }],
    });
    expect(createAppointment).toHaveBeenCalledOnce();
    expect(createAppointment.mock.calls[0][2]).toMatchObject({
      requestKey: opId,
    });
  });

  it("passes a prepared delegation to the normal owner assignment service", async () => {
    const appointmentId = "00000000-0000-4000-8000-000000000019";
    const assigneeId = "00000000-0000-4000-8000-000000000021";
    const body = {
      operations: [
        {
          opId,
          action: "prepareDelegation",
          payload: { appointmentId, assigneeId, baseVersion: 7 },
        },
      ],
    };
    authenticate.mockResolvedValue({ userId: actorId, sessionId });
    assign.mockResolvedValueOnce({ status: "assigned", version: 8 });
    const response = await send(
      {
        Origin: origin,
        "X-Agenda-CSRF": "1",
        Cookie: `__Host-agenda_access=${token}`,
      },
      body,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      results: [{ opId, status: "applied", version: 8 }],
    });
    expect(assign.mock.calls[0].slice(1, 4)).toEqual([
      token,
      appointmentId,
      { requestKey: opId, assigneeId, baseVersion: 7 },
    ]);
  });

  it("routes a deferred assistant edit only through the normal change request service", async () => {
    const appointmentId = "00000000-0000-4000-8000-000000000019";
    const requestId = "00000000-0000-4000-8000-000000000024";
    const expiresAt = new Date("2026-12-19T10:20:00Z");
    authenticate.mockResolvedValue({ userId: actorId, sessionId });
    changeRequest.mockResolvedValueOnce({
      status: "created",
      requestId,
      expiresAt,
    });
    const payload = {
      appointmentId,
      baseVersion: 4,
      patch: { title: "Propuesta ficticia" },
    };
    const response = await send(
      {
        Origin: origin,
        "X-Agenda-CSRF": "1",
        Cookie: `__Host-agenda_access=${token}`,
      },
      { operations: [{ opId, action: "requestChange", payload }] },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      results: [
        {
          opId,
          status: "applied",
          resultId: requestId,
          expiresAt: expiresAt.toISOString(),
        },
      ],
    });
    expect(changeRequest).toHaveBeenCalledOnce();
    expect(changeRequest.mock.calls[0].slice(1, 3)).toEqual([
      token,
      { ...payload, requestKey: opId },
    ]);
    expect(createAppointment).not.toHaveBeenCalled();
  });
});
it("mounts sync in the normal mobile application and leaves it unavailable to web clients", async () => {
  const prisma = {
    $transaction: (callback: (tx: object) => unknown) => callback({}),
  } as unknown as PrismaClient;
  type Identity = Parameters<typeof createApplicationHttpApp>[0]["identity"];
  const clock = () => new Date();
  async function fromApp(
    channel: Identity["channel"],
    headers: Record<string, string>,
  ) {
    const app = createApplicationHttpApp({
      identity: { channel } as Identity,
      appointments: { prisma, clock },
    });
    const listener = app.listen(0, "127.0.0.1");
    try {
      await once(listener, "listening");
      const address = listener.address();
      if (!address || typeof address === "string")
        throw new Error("Test listener unavailable");
      // Native callers send bearer headers without Fetch Metadata. Node fetch
      // always adds Sec-Fetch-Mode, which the mobile boundary correctly rejects.
      const payload = JSON.stringify(createTimed);
      return await new Promise<{ status: number; body: unknown }>(
        (resolve, reject) => {
          const client = request(
            {
              hostname: "127.0.0.1",
              port: address.port,
              path: "/api/v1/sync/operations",
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(payload),
                ...headers,
              },
            },
            (response) => {
              response.setEncoding("utf8");
              let data = "";
              response.on("data", (chunk: string) => {
                data += chunk;
              });
              response.on("error", reject);
              response.on("end", () => {
                const status = response.statusCode ?? 0;
                try {
                  resolve({
                    status,
                    body: status === 200 ? JSON.parse(data) : null,
                  });
                } catch (error) {
                  reject(error);
                }
              });
            },
          );
          client.on("error", reject);
          client.end(payload);
        },
      );
    } finally {
      listener.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        listener.close((error) => (error ? reject(error) : resolve())),
      );
    }
  }

  authenticate.mockResolvedValue({ userId: actorId, sessionId });
  createAppointment.mockResolvedValue({ status: "calendar-not-found" });

  await expect(fromApp({ kind: "mobile" }, {})).resolves.toEqual({
    status: 401,
    body: null,
  });
  await expect(
    fromApp({ kind: "web", origin }, { Authorization: `Bearer ${token}` }),
  ).resolves.toEqual({
    status: 404,
    body: null,
  });
  expect(authenticate).not.toHaveBeenCalled();
  await expect(
    fromApp({ kind: "mobile" }, { Authorization: `Bearer ${token}` }),
  ).resolves.toEqual({
    status: 200,
    body: { results: [{ opId, status: "rejected", code: "NOT_AVAILABLE" }] },
  });
  expect(createAppointment).toHaveBeenCalledOnce();
});
