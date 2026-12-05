import { createServer } from "node:http";
import { once } from "node:events";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRegistrationApp } from "../apps/backend/src/registration-router.js";

let base: string;
let calls = 0;
const app = createRegistrationApp({
  async register({ email }) {
    calls++;
    if (email === "failure@example.invalid")
      throw new Error("synthetic private detail");
  },
  async resend() {
    calls++;
  },
  async verify({ code }) {
    calls++;
    return code === "ABCDEFGH";
  },
});
const server = createServer(app);
beforeAll(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("No local test port");
  base = `http://127.0.0.1:${address.port}/api/v1/auth`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});
function post(path: string, body: unknown) {
  return fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
describe("registration HTTP transport with synthetic services", () => {
  it("rejects oversized JSON before the service and emits no session cookies", async () => {
    const before = calls;
    const response = await post("/register", {
      email: "example@example.invalid",
      password: "x".repeat(101 * 1024),
    });
    expect(response.status).toBe(413);
    expect(await response.text()).toBe("");
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(calls).toBe(before);
  });
  it("returns empty uncached accepted responses for registration and resend", async () => {
    for (const email of ["new@example.invalid", "existing@example.invalid"]) {
      for (const path of ["/register", "/email/resend"]) {
        const response = await post(
          path,
          path === "/register"
            ? { email, password: "synthetic-password" }
            : { email },
        );
        expect(response.status).toBe(202);
        expect(await response.text()).toBe("");
        expect(response.headers.get("cache-control")).toBe("no-store");
      }
    }
  });
  it("rejects malformed bodies before invoking services", async () => {
    const before = calls;
    for (const body of [
      {},
      { email: 1 },
      { email: "example", password: "example", role: "admin" },
      null,
      [],
    ]) {
      expect((await post("/register", body)).status).toBe(400);
    }
    const response = await fetch(base + "/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{",
    });
    expect(response.status).toBe(400);
    expect(calls).toBe(before);
  });
  it("consumes a successful service result and hides failures", async () => {
    expect(
      (
        await post("/email/verify", {
          email: "example@example.invalid",
          code: "ABCDEFGH",
        })
      ).status,
    ).toBe(204);
    const denied = await post("/email/verify", {
      email: "example@example.invalid",
      code: "invalid",
    });
    expect(denied.status).toBe(400);
    expect(await denied.text()).toBe("");
    const failed = await post("/register", {
      email: "failure@example.invalid",
      password: "synthetic-password",
    });
    expect(failed.status).toBe(503);
    expect(await failed.text()).toBe("");
    expect(failed.headers.get("cache-control")).toBe("no-store");
  });
});
