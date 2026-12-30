import { createServer } from "node:http";
import { once } from "node:events";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createRegistrationApp,
  type RegistrationTransportService,
} from "../apps/backend/src/registration-router.js";

let base: string;
let calls = 0;
let lastEmail: string | undefined;
const origin = "https://agenda.example.invalid";
const postHeaders = {
  "Content-Type": "application/json",
  Origin: origin,
  "X-Agenda-CSRF": "1",
};
const service: RegistrationTransportService = {
  async register({ email }) {
    calls++;
    lastEmail = email;
    if (email === "failure@example.invalid")
      throw new Error("synthetic private detail");
  },
  async resend({ email }) {
    calls++;
    lastEmail = email;
  },
  async verify({ email, code }) {
    calls++;
    lastEmail = email;
    return code === "ABCDEFGH";
  },
};
const app = createRegistrationApp(service, { kind: "web", origin });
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
    headers: postHeaders,
    body: JSON.stringify(body),
  });
}
describe("registration HTTP transport with synthetic services", () => {
  it("rejects web requests without proof of origin and CSRF protection", async () => {
    const before = calls;
    const rejectedHeaders: HeadersInit[] = [
      { ...postHeaders, Origin: "https://untrusted.example.invalid" },
      { "Content-Type": "application/json", Origin: origin },
    ];
    for (const headers of rejectedHeaders) {
      const response = await fetch(base + "/register", {
        method: "POST",
        headers,
        body: JSON.stringify({ email: "owner@example.invalid" }),
      });
      expect(response.status).toBe(403);
    }
    expect(calls).toBe(before);
  });
  it("never accepts an initial password or verifies without a chosen password", async () => {
    const before = calls;
    expect(
      (
        await post("/register", {
          email: "owner@example.invalid",
          password: "third-party-password",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await post("/email/verify", {
          email: "owner@example.invalid",
          code: "ABCDEFGH",
        })
      ).status,
    ).toBe(400);
    for (const code of [
      "abcdefgh",
      " ABCDEFGH",
      "ABCDEFGH ",
      "ABCDEFG0",
      "ABCDEFG1",
    ]) {
      expect(
        (
          await post("/email/verify", {
            email: "owner@example.invalid",
            code,
            password: "synthetic-password",
          })
        ).status,
      ).toBe(400);
    }
    expect(
      (await post("/register", { email: "Name <owner@example.invalid>" }))
        .status,
    ).toBe(400);
    expect(calls).toBe(before);
  });
  it("rejects passwords outside the approved input policy before querying identity", async () => {
    const before = calls;
    for (const password of [
      "short",
      "x".repeat(1025),
      "malformed-\ud800-password",
    ]) {
      const response = await post("/email/verify", {
        email: "owner@example.invalid",
        code: "ABCDEFGH",
        password,
      });
      expect(response.status).toBe(400);
      expect(await response.text()).toBe("");
    }
    expect(calls).toBe(before);
  });
  it("rejects oversized JSON before the service and emits no session cookies", async () => {
    const before = calls;
    const response = await post("/register", {
      email: "example@example.invalid",
      extra: "x".repeat(101 * 1024),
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
        const response = await post(path, { email });
        expect(response.status).toBe(202);
        expect(await response.text()).toBe("");
        expect(response.headers.get("cache-control")).toBe("no-store");
      }
    }
  });
  it("passes the approved canonical identity to every service operation", async () => {
    const input = "Owner+Tag@B\u00fccher.Example";
    const expected = "Owner+Tag@xn--bcher-kva.example";
    for (const path of ["/register", "/email/resend"]) {
      lastEmail = undefined;
      expect((await post(path, { email: input })).status).toBe(202);
      expect(lastEmail).toBe(expected);
    }
    lastEmail = undefined;
    expect(
      (
        await post("/email/verify", {
          email: input,
          code: "ABCDEFGH",
          password: "synthetic-password",
        })
      ).status,
    ).toBe(204);
    expect(lastEmail).toBe(expected);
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
    for (const path of ["/register", "/email/resend", "/email/verify"]) {
      const body =
        path === "/email/verify"
          ? {
              email: "Name <owner@example.invalid>",
              code: "ABCDEFGH",
              password: "synthetic-password",
            }
          : { email: "Name <owner@example.invalid>" };
      expect((await post(path, body)).status).toBe(400);
    }
    const response = await fetch(base + "/register", {
      method: "POST",
      headers: postHeaders,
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
          password: "synthetic-password",
        })
      ).status,
    ).toBe(204);
    const denied = await post("/email/verify", {
      email: "example@example.invalid",
      code: "BBBBBBBB",
      password: "synthetic-password",
    });
    expect(denied.status).toBe(400);
    expect(await denied.text()).toBe("");
    const failed = await post("/register", {
      email: "failure@example.invalid",
    });
    expect(failed.status).toBe(503);
    expect(await failed.text()).toBe("");
    expect(failed.headers.get("cache-control")).toBe("no-store");
  });
});
