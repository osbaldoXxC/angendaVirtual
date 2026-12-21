import type { PrismaClient } from "@prisma/client";
import express from "express";
import { once } from "node:events";
import { expect, it, vi } from "vitest";
import { admitMlJob } from "../src/ml-coordinator.js";
import { createMlCoordinatorRouter } from "../src/ml-coordinator-http.js";
import { erasePrivateHistory, readPrivateHistory } from "../src/nlu-history.js";

vi.mock("../src/ml-coordinator.js", async (original) => ({
  ...(await original<typeof import("../src/ml-coordinator.js")>()),
  admitMlJob: vi.fn(),
}));

vi.mock("../src/nlu-history.js", async (original) => ({
  ...(await original<typeof import("../src/nlu-history.js")>()),
  erasePrivateHistory: vi.fn(),
  readPrivateHistory: vi.fn(),
}));

it("protects private history and requires a runtime for new work", async () => {
  const origin = "https://agenda.example.invalid";
  const ownerId = "00000000-0000-4000-8000-000000000011";
  const conversationId = "00000000-0000-4000-8000-000000000012";
  const token = "A".repeat(43);
  const read = vi.mocked(readPrivateHistory);
  const erase = vi.mocked(erasePrivateHistory);
  read.mockResolvedValueOnce({
    status: "ok",
    title: null,
    revision: 1,
    messages: [],
  });
  erase.mockResolvedValueOnce({ status: "deleted" });
  const admit = vi.mocked(admitMlJob);
  admit.mockResolvedValueOnce({ status: "admitted", jobId: conversationId });

  const app = express();
  const prisma = {} as PrismaClient;
  app.use(
    "/api/v1/ml",
    createMlCoordinatorRouter({
      prisma,
      clock: () => new Date(),
      channel: { kind: "web", origin },
    }),
  );
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Synthetic listener unavailable");
    const coordinator = `http://127.0.0.1:${address.port}/api/v1/ml`;
    const history = coordinator + "/history";
    const url = `${history}/${ownerId}/${conversationId}`;
    const headers = { Origin: origin, Cookie: `__Host-agenda_access=${token}` };
    const missing = await fetch(url, { headers: { Origin: origin } });
    expect(missing.status).toBe(401);
    expect(read).not.toHaveBeenCalled();

    const current = await fetch(url, {
      headers: { ...headers, "If-None-Match": "*" },
    });
    expect(current.status).toBe(200);
    expect(current.headers.get("cache-control")).toContain("no-store");
    expect(current.headers.has("etag")).toBe(false);
    expect(await current.json()).toEqual({
      title: null,
      revision: 1,
      messages: [],
    });
    expect(read).toHaveBeenCalledWith(
      prisma,
      token,
      { ownerId, conversationId },
      expect.any(Function),
    );

    const deletion = { scope: "conversation", conversationId };
    const jsonHeaders = { ...headers, "Content-Type": "application/json" };
    const missingCsrf = await fetch(history + "/delete", {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify(deletion),
    });
    expect(missingCsrf.status).toBe(403);
    expect(erase).not.toHaveBeenCalled();

    const deleted = await fetch(history + "/delete", {
      method: "POST",
      headers: { ...jsonHeaders, "X-Agenda-CSRF": "1" },
      body: JSON.stringify(deletion),
    });
    expect(deleted.status).toBe(204);
    expect(erase).toHaveBeenCalledWith(
      prisma,
      token,
      deletion,
      expect.any(Function),
    );
    const admission = await fetch(coordinator, {
      method: "POST",
      headers: { ...jsonHeaders, "X-Agenda-CSRF": "1" },
      body: JSON.stringify({ ownerId, kind: "NLU" }),
    });
    expect(admission.status).toBe(503);
    expect(admit).not.toHaveBeenCalled();
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
