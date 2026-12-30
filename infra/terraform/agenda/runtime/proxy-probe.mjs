import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { request } from "node:https";
import { createRequire } from "node:module";
import { setTimeout } from "node:timers/promises";

const requireBackend = createRequire("/app/apps/backend/src/server.ts");
const { PrismaClient } = requireBackend("@prisma/client");
const { PrismaPg } = requireBackend("@prisma/adapter-pg");
const { issueAuthenticatedSession } =
  await import("/app/apps/backend/src/session-tokens.ts");
const ca = readFileSync("/test/tls.pem");
const route = "/api/v1/auth/sessions";
const origin = "https://127.0.0.1:9443";
const phase = process.env.AGENDA_TEST_PHASE;
assert.ok(["healthy", "failover"].includes(phase));

function call(port, method = "GET", path = route, headers = {}, body) {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: "127.0.0.1", port, path, method, ca, headers },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString(),
          }),
        );
        res.on("error", reject);
      },
    );
    req.setTimeout(3200, () =>
      req.destroy(new Error("Local proxy request timed out")),
    );
    req.on("error", reject);
    req.end(body);
  });
}

async function waitForApi(port) {
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const r = await call(port);
      if (r.status === 401) return;
    } catch {
      // The backend may still be connecting to the ephemeral database.
    }
    await setTimeout(500);
  }
  throw new Error("Local backend readiness failed");
}

async function seed(db) {
  const userId = randomUUID();
  await db.user.create({ data: { id: userId } });
  const session = await db.$transaction((tx) =>
    issueAuthenticatedSession(tx, userId, null, new Date()),
  );
  assert.equal(session.status, "issued");
  return session;
}

function assertNoStore(response, status) {
  assert.equal(response.status, status);
  assert.equal(response.headers["cache-control"], "no-store");
  assert.equal(response.headers.etag, undefined);
}

function accessCookie(session) {
  return { Cookie: "__Host-agenda_access=" + session.accessToken };
}

function assertScope(response, expected) {
  assertNoStore(response, 200);
  assert.equal(response.headers["set-cookie"], undefined);
  const result = JSON.parse(response.body);
  assert.equal(result.currentSessionId, expected.sessionId);
  assert.deepEqual(
    result.sessions.map((session) => session.id),
    [expected.sessionId],
  );
}

await waitForApi(8444);
if (phase === "healthy") await waitForApi(8443);
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
try {
  const a = await seed(db);
  const b = await seed(db);
  const seen = new Set();
  for (const expected of [a, b, b, a, a, b]) {
    const res = await call(9443, "GET", route, accessCookie(expected));
    assertScope(res, expected);
    const selected = res.headers["x-agenda-lab-upstream"].split(", ").at(-1);
    seen.add(selected);
  }

  assert.deepEqual(
    [...seen].sort(),
    phase === "healthy"
      ? ["127.0.0.1:8443", "127.0.0.1:8444"]
      : ["127.0.0.1:8444"],
  );
  assertNoStore(await call(9443), 401);
  assertNoStore(
    await call(9443, "GET", route, { Origin: "https://other.invalid" }),
    403,
  );

  if (phase === "healthy") {
    const loggedOut = await call(
      9443,
      "POST",
      "/api/v1/auth/logout",
      {
        Origin: origin,
        "X-Agenda-CSRF": "1",
        Cookie: "__Host-agenda_refresh=" + a.refreshToken,
        "Content-Type": "application/json",
        "Content-Length": "2",
      },
      "{}",
    );
    assertNoStore(loggedOut, 204);
    assert.match(
      loggedOut.headers["x-agenda-lab-upstream"],
      /^127\.0\.0\.1:844[34]$/,
    );
    assertNoStore(await call(9443, "GET", route, accessCookie(a)), 401);
    assertScope(await call(9443, "GET", route, accessCookie(b)), b);
    console.log("T029_PROXY_LOGOUT_PASS single_attempt=yes revoked=401");
  }
  console.log("T029_PROXY_PASS phase=" + phase + " scopes=2");
} finally {
  await db.$disconnect();
}
