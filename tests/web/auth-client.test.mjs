import assert from "node:assert/strict";
import { afterEach, test } from "vitest";
import {
  resendLogin,
  startLogin,
  verifyLogin,
} from "../../apps/web/src/auth-client.js";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

const proof = {
  challengeId: "f6f94433-2b56-482f-a909-267a7b2f9c35",
  attemptToken: "A".repeat(43),
};

test("login uses the web contract and returns only a valid challenge", async () => {
  globalThis.fetch = async (path, request) => {
    assert.equal(path, "/api/v1/auth/login");
    assert.equal(request.credentials, "include");
    assert.equal(request.cache, "no-store");
    assert.equal(request.headers["X-Agenda-CSRF"], "1");
    assert.deepEqual(JSON.parse(request.body), {
      email: "user@example.test",
      password: "synthetic",
    });
    return { status: 202, json: async () => proof };
  };
  assert.deepEqual(await startLogin("user@example.test", "synthetic"), {
    status: "challenge",
    proof,
  });
  globalThis.fetch = async () => ({
    status: 202,
    json: async () => ({ challengeId: "bad", attemptToken: "bad" }),
  });
  assert.deepEqual(await startLogin("user@example.test", "synthetic"), {
    status: "unavailable",
  });
});

test("verification distinguishes the contract statuses without exposing details", async () => {
  for (const [httpStatus, status] of [
    [204, "verified"],
    [401, "denied"],
    [409, "session-limit"],
    [503, "unavailable"],
  ]) {
    globalThis.fetch = async (path, request) => {
      assert.equal(path, "/api/v1/auth/login/verify");
      assert.deepEqual(JSON.parse(request.body), {
        ...proof,
        code: "ABCDEFGH",
      });
      return { status: httpStatus };
    };
    assert.deepEqual(await verifyLogin(proof, "ABCDEFGH"), { status });
  }
});

test("resend supplies the request ID and preserves neutral responses", async () => {
  globalThis.fetch = async (path, request) => {
    assert.equal(path, "/api/v1/auth/login/resend");
    assert.deepEqual(JSON.parse(request.body), {
      ...proof,
      requestId: "request-id",
    });
    return { status: 202 };
  };
  assert.deepEqual(await resendLogin(proof, "request-id"), { status: "sent" });
});

test("session selection requires an authenticated server list and explicit selection", async () => {
  const sessions = [
    {
      id: "4b7aa7b8-8338-45eb-b589-b2049c02b90c",
      deviceLabel: "Synthetic device",
      lastActivityAt: "2026-12-08T12:00:00.000Z",
    },
  ];
  globalThis.fetch = async () => ({
    status: 409,
    json: async () => ({ status: "selection-required", sessions }),
  });
  assert.deepEqual(await verifyLogin(proof, "ABCDEFGH"), {
    status: "selection-required",
    sessions,
  });
  globalThis.fetch = async (_path, request) => {
    assert.deepEqual(JSON.parse(request.body), {
      ...proof,
      code: "ABCDEFGH",
      selectedSessionId: sessions[0].id,
    });
    return { status: 204 };
  };
  assert.deepEqual(
    await verifyLogin(proof, "ABCDEFGH", undefined, sessions[0].id),
    {
      status: "verified",
    },
  );
});

test("invalid or empty session-limit responses never offer a selection", async () => {
  const badLists = [
    [],
    [{ id: "bad", deviceLabel: null, lastActivityAt: "2026-12-08T12:00:00Z" }],
    [{ id: proof.challengeId, deviceLabel: null, lastActivityAt: "bad" }],
    Array.from({ length: 6 }, () => ({
      id: proof.challengeId,
      deviceLabel: null,
      lastActivityAt: "2026-12-08T12:00:00Z",
    })),
  ];
  for (const sessions of badLists) {
    globalThis.fetch = async () => ({
      status: 409,
      json: async () => ({ status: "selection-required", sessions }),
    });
    assert.deepEqual(await verifyLogin(proof, "ABCDEFGH"), {
      status: "session-limit",
    });
  }
  globalThis.fetch = async () => ({
    status: 409,
    json: async () => {
      throw new Error("empty");
    },
  });
  assert.deepEqual(await verifyLogin(proof, "ABCDEFGH"), {
    status: "session-limit",
  });
});
