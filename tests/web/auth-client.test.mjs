import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vitest";
import {
  listSessions,
  logoutSession,
  markLoginSucceeded,
  refreshSession,
  resendLogin,
  revokeSession,
  startLogin,
  verifyLogin,
} from "../../apps/web/src/auth-client.js";

const originalFetch = globalThis.fetch;
beforeEach(() => {
  let tail = Promise.resolve();
  vi.stubGlobal("navigator", {
    locks: {
      request(name, action) {
        assert.equal(name, "agenda:session-lifecycle:v1");
        const result = tail.then(action);
        tail = result.then(
          () => {},
          () => {},
        );
        return result;
      },
    },
  });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  markLoginSucceeded();
  vi.unstubAllGlobals();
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

test("concurrent refresh requests use one CSRF read and one rotation", async () => {
  const token = "A".repeat(43);
  const calls = [];
  let finish;
  const rotation = new Promise((resolve) => {
    finish = resolve;
  });
  globalThis.fetch = async (path, request) => {
    calls.push(path);
    assert.equal(request.credentials, "include");
    assert.equal(request.cache, "no-store");
    if (path.endsWith("/csrf"))
      return { status: 200, json: async () => ({ csrfToken: token }) };
    assert.equal(path, "/api/v1/auth/refresh");
    assert.equal(request.headers["X-Agenda-CSRF"], token);
    assert.equal(request.body, "{}");
    return rotation;
  };
  const first = refreshSession();
  const second = refreshSession();
  assert.equal(first, second);
  await new Promise((resolve) => setTimeout(resolve, 0));
  finish({ status: 204 });
  assert.deepEqual(await first, { status: "refreshed" });
  assert.deepEqual(await second, { status: "refreshed" });
  assert.deepEqual(calls, ["/api/v1/auth/csrf", "/api/v1/auth/refresh"]);
});

test("an uncertain refresh is never replayed until a new login succeeds", async () => {
  let count = 0;
  globalThis.fetch = async (path) => {
    count += 1;
    if (path.endsWith("/csrf"))
      return { status: 200, json: async () => ({ csrfToken: "A".repeat(43) }) };
    throw new Error("response lost");
  };
  assert.deepEqual(await refreshSession(), { status: "uncertain" });
  assert.deepEqual(await refreshSession(), { status: "uncertain" });
  assert.equal(count, 2);
  markLoginSucceeded();
  globalThis.fetch = async (path) => {
    count += 1;
    return path.endsWith("/csrf")
      ? { status: 200, json: async () => ({ csrfToken: "A".repeat(43) }) }
      : { status: 204 };
  };
  assert.deepEqual(await refreshSession(), { status: "refreshed" });
  assert.equal(count, 4);
});

test("logout waits for an in-flight refresh and obtains a fresh CSRF token", async () => {
  let finish;
  const rotation = new Promise((resolve) => {
    finish = resolve;
  });
  const calls = [];
  globalThis.fetch = async (path, request) => {
    calls.push(path);
    if (path.endsWith("/csrf"))
      return { status: 200, json: async () => ({ csrfToken: "B".repeat(43) }) };
    assert.equal(request.headers["X-Agenda-CSRF"], "B".repeat(43));
    assert.equal(request.body, "{}");
    return path.endsWith("/refresh") ? rotation : { status: 204 };
  };
  const refreshing = refreshSession();
  const loggingOut = logoutSession();
  await new Promise((resolve) => setTimeout(resolve, 0));
  finish({ status: 204 });
  assert.deepEqual(await refreshing, { status: "refreshed" });
  assert.deepEqual(await loggingOut, { status: "logged-out" });
  assert.deepEqual(calls, [
    "/api/v1/auth/csrf",
    "/api/v1/auth/refresh",
    "/api/v1/auth/csrf",
    "/api/v1/auth/logout",
  ]);
});

test("invalid CSRF responses and revoked sessions prevent mutations", async () => {
  let count = 0;
  globalThis.fetch = async () => {
    count += 1;
    return { status: 200, json: async () => ({ csrfToken: "invalid" }) };
  };
  assert.deepEqual(await refreshSession(), { status: "unavailable" });
  assert.equal(count, 1);
  globalThis.fetch = async () => ({ status: 401 });
  assert.deepEqual(await logoutSession(), { status: "unauthorized" });
});

test("refresh fails closed without cross-tab locking while logout stays available", async () => {
  vi.stubGlobal("navigator", {});
  let count = 0;
  globalThis.fetch = async (path) => {
    count += 1;
    return path.endsWith("/csrf")
      ? { status: 200, json: async () => ({ csrfToken: "A".repeat(43) }) }
      : { status: 204 };
  };
  assert.deepEqual(await refreshSession(), {
    status: "coordination-unavailable",
  });
  assert.equal(count, 0);
  assert.deepEqual(await logoutSession(), { status: "logged-out" });
  assert.equal(count, 2);
});

test("independent tab clients serialize refresh and revalidate after a lost response", async () => {
  const secondTab =
    await import("../../apps/web/src/auth-client.js?second-tab");
  secondTab.markLoginSucceeded();
  let finish;
  const firstPost = new Promise((resolve) => {
    finish = resolve;
  });
  const calls = [];
  let csrfReads = 0;
  globalThis.fetch = async (path) => {
    calls.push(path);
    if (path.endsWith("/csrf")) {
      csrfReads += 1;
      return csrfReads === 1
        ? { status: 200, json: async () => ({ csrfToken: "A".repeat(43) }) }
        : { status: 401 };
    }
    return firstPost;
  };
  const first = refreshSession();
  const second = secondTab.refreshSession();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(calls, ["/api/v1/auth/csrf", "/api/v1/auth/refresh"]);
  finish(Promise.reject(new Error("response lost")));
  assert.deepEqual(await first, { status: "uncertain" });
  assert.deepEqual(await second, { status: "unauthorized" });
  assert.deepEqual(calls, [
    "/api/v1/auth/csrf",
    "/api/v1/auth/refresh",
    "/api/v1/auth/csrf",
  ]);
});

const ownedSession = {
  id: "4b7aa7b8-8338-45eb-b589-b2049c02b90c",
  deviceLabel: "Synthetic device",
  lastActivityAt: "2026-12-08T12:00:00.000Z",
};

test("session list projects minimal metadata and rejects malformed responses", async () => {
  globalThis.fetch = async (path, options) => {
    assert.equal(path, "/api/v1/auth/sessions");
    assert.equal(options.credentials, "include");
    assert.equal(options.cache, "no-store");
    return {
      status: 200,
      json: async () => ({
        sessions: [{ ...ownedSession, secret: "not exposed" }],
      }),
    };
  };
  assert.deepEqual(await listSessions(), {
    status: "ok",
    sessions: [ownedSession],
  });
  globalThis.fetch = async () => ({
    status: 200,
    json: async () => ({ sessions: [ownedSession, ownedSession] }),
  });
  assert.deepEqual(await listSessions(), { status: "unavailable" });
  globalThis.fetch = async () => ({ status: 401 });
  assert.deepEqual(await listSessions(), { status: "unauthorized" });
});

test("session revocation requires CSRF and revalidates the actor afterwards", async () => {
  const calls = [];
  globalThis.fetch = async (path, request) => {
    calls.push(path);
    assert.equal(request.credentials, "include");
    assert.equal(request.cache, "no-store");
    if (path.endsWith("/csrf"))
      return { status: 200, json: async () => ({ csrfToken: "C".repeat(43) }) };
    if (request.method === "DELETE") {
      assert.equal(path, `/api/v1/auth/sessions/${ownedSession.id}`);
      assert.equal(request.headers["X-Agenda-CSRF"], "C".repeat(43));
      return { status: 204 };
    }
    return { status: 200, json: async () => ({ sessions: [ownedSession] }) };
  };
  assert.deepEqual(await revokeSession(ownedSession.id), {
    status: "revoked",
    sessions: [ownedSession],
  });
  assert.deepEqual(calls, [
    "/api/v1/auth/csrf",
    `/api/v1/auth/sessions/${ownedSession.id}`,
    "/api/v1/auth/sessions",
  ]);
});

test("revoking the current session clears local refresh authority", async () => {
  globalThis.fetch = async (path, request) => {
    if (path.endsWith("/csrf"))
      return { status: 200, json: async () => ({ csrfToken: "C".repeat(43) }) };
    return request.method === "DELETE" ? { status: 204 } : { status: 401 };
  };
  assert.deepEqual(await revokeSession(ownedSession.id), {
    status: "actor-unavailable",
  });
  assert.deepEqual(await refreshSession(), { status: "uncertain" });
});

test("invalid IDs, unavailable CSRF and uncertain DELETE do not claim success", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    throw new Error("offline");
  };
  assert.deepEqual(await revokeSession("../bad"), { status: "invalid" });
  assert.equal(calls, 0);
  assert.deepEqual(await revokeSession(ownedSession.id), {
    status: "unavailable",
  });
  assert.equal(calls, 1);
  globalThis.fetch = async (path) => {
    if (path.endsWith("/csrf"))
      return { status: 200, json: async () => ({ csrfToken: "C".repeat(43) }) };
    throw new Error("response lost");
  };
  assert.deepEqual(await revokeSession(ownedSession.id), {
    status: "uncertain",
  });
  assert.deepEqual(await refreshSession(), { status: "uncertain" });
});

test("foreign or already revoked sessions return not-found without claiming success", async () => {
  let requests = 0;
  globalThis.fetch = async (path) => {
    requests += 1;
    return path.endsWith("/csrf")
      ? { status: 200, json: async () => ({ csrfToken: "C".repeat(43) }) }
      : { status: 404 };
  };
  assert.deepEqual(await revokeSession(ownedSession.id), {
    status: "not-found",
  });
  assert.equal(requests, 2);
});
