import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { once } from "node:events";
import express from "express";
import { createMlCoordinatorRouter } from "../src/ml-coordinator-http.js";

const origin = "https://agenda.example.invalid";
const token = "A".repeat(43);
const state = vi.fn();
const app = express();
app.use(
  createMlCoordinatorRouter({
    prisma: {} as never,
    clock: () => new Date(),
    channel: { kind: "web", origin },
    textRuntime: { learning: { state } } as never,
  }),
);
let server: ReturnType<typeof app.listen>, base: string;
beforeAll(async () => {
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("listener");
  base = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => {
  server.close();
  await once(server, "close");
});

it("authenticates and applies CSRF protection to learning controls", async () => {
  const headers = { Origin: origin, Cookie: `__Host-agenda_access=${token}` };
  state.mockResolvedValue({ status: "ok", enabled: true, available: true });
  const get = await fetch(`${base}/voice/learning`, { headers });
  expect(await get.json()).toEqual({ enabled: true, available: true });
  expect(state).toHaveBeenCalledWith(token, undefined);
  const rejected = await fetch(`${base}/voice/learning`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "erase" }),
  });
  expect(rejected.status).toBe(403);
  const post = await fetch(`${base}/voice/learning`, {
    method: "POST",
    headers: {
      ...headers,
      "Content-Type": "application/json",
      "X-Agenda-CSRF": "1",
    },
    body: JSON.stringify({ action: "pause" }),
  });
  expect(post.status).toBe(200);
  expect(state).toHaveBeenCalledWith(token, { action: "pause" });
  state.mockResolvedValue({ status: "invalid" });
  const invalid = await fetch(`${base}/voice/learning`, {
    method: "POST",
    headers: {
      ...headers,
      "Content-Type": "application/json",
      "X-Agenda-CSRF": "1",
    },
    body: JSON.stringify({ action: "erase", accountId: "other" }),
  });
  expect(invalid.status).toBe(400);
});
