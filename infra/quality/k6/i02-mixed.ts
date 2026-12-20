/** Mixed loopback load with real agenda routes and synthetic recovery custody. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import express from "express";
import { createTimedAppointmentRouter } from "../../../apps/backend/src/timed-appointment-http.js";
import { issueAuthenticatedSession } from "../../../apps/backend/src/session-tokens.js";
import { withSyntheticCustody } from "../../../apps/backend/tests/collaboration-custody-fixture.js";

const expectedCluster = process.env.AGENDA_SYNTHETIC_CLUSTER_ID;
const url = new URL(process.env.DATABASE_URL ?? "");
assert.match(expectedCluster ?? "", /^\d+$/);
assert.equal(url.protocol, "postgresql:");
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/agenda_test");
assert.equal(url.username, "agenda_test");
assert.ok(url.port && !url.search && !url.hash);
assert.equal(process.env.AGENDA_ALLOW_SYNTHETIC_DB, "1");
assert.equal(process.env.AGENDA_TEST_PREPARED, "1");
const handshake = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url.toString() }),
});
try {
  const [identity] = await handshake.$queryRaw<
    Array<{ id: string; db: string; role: string }>
  >`
    SELECT system_identifier::text AS id, current_database() AS db, current_user AS role FROM pg_control_system()
  `;
  assert.deepEqual(
    identity,
    { id: expectedCluster, db: "agenda_test", role: "agenda_test" },
    "synthetic cluster identity",
  );
} finally {
  await handshake.$disconnect();
}

const origin = "https://agenda.example.invalid";
const clock = () => new Date();
const operations = new Map<string, number[]>();
const context = "I02 synthetic mixed";
await withSyntheticCustody(async (db, onNextPrepared) => {
  const [identity] = await db.$queryRaw<Array<{ id: string }>>`
    SELECT system_identifier::text AS id FROM pg_control_system()
  `;
  assert.equal(identity?.id, expectedCluster, "synthetic cluster identity");
  const accounts = await db.$transaction(async (tx) => {
    const owners = [];
    for (let index = 1; index <= 10; index++) {
      const ownerId = randomUUID();
      const calendar = await tx.calendar.create({
        data: { id: randomUUID(), owner: { create: { id: ownerId } } },
      });
      const session = await issueAuthenticatedSession(
        tx,
        ownerId,
        null,
        clock(),
      );
      assert.equal(session.status, "issued");
      owners.push({
        ownerId,
        calendarId: calendar.id,
        token: session.accessToken,
      });
    }
    return owners;
  });
  const app = express();
  app.use(
    "/api/v1/appointments",
    createTimedAppointmentRouter({
      prisma: db,
      clock,
      channel: { kind: "web", origin },
    }),
  );
  const server = app.listen(0, "127.0.0.1");
  const ownerIds = accounts.map(({ ownerId }) => ownerId);
  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}/api/v1/appointments/civil`;
    const startDate = new Date(Date.now() + 86_400_000)
      .toISOString()
      .slice(0, 10);
    const request = async (
      name: string,
      token: string,
      status: number,
      path = "",
      input?: object,
    ) => {
      const start = performance.now();
      const response = await fetch(base + path, {
        method: input ? "POST" : "GET",
        headers: {
          Origin: origin,
          Cookie: "__Host-agenda_access=" + token,
          ...(input
            ? { "Content-Type": "application/json", "X-Agenda-CSRF": "1" }
            : {}),
        },
        ...(input ? { body: JSON.stringify(input) } : {}),
        redirect: "error",
        signal: AbortSignal.timeout(12000),
      });
      assert.equal(response.status, status, name);
      const body =
        status >= 400 ? await response.text() : await response.json();
      const measurements = operations.get(name) ?? [];
      measurements.push(performance.now() - start);
      operations.set(name, measurements);
      return body;
    };

    const inputs = accounts.map(({ calendarId }, index) => ({
      calendarId,
      requestKey: randomUUID(),
      type: "DATE_ONLY",
      startDate,
      title: `${context} ${index + 1}`,
      reason: "Ensayo",
      place: "Local",
      modality: "VIRTUAL",
      visibility: "PRIVATE",
    }));
    const admitted = Promise.withResolvers<void>();
    const competing = Promise.withResolvers<void>();
    onNextPrepared(async () => {
      admitted.resolve();
      await competing.promise;
    });
    const first = request("create", accounts[0].token, 201, "", inputs[0]);
    try {
      await Promise.race([
        admitted.promise,
        first.then(() =>
          assert.fail("Expected prepared transaction before HTTP success"),
        ),
      ]);
      const body = await request(
        "contended-write-rejected",
        accounts[1].token,
        503,
        "",
        inputs[1],
      );
      assert.ok(!String(body).includes(inputs[1].title));
      assert.equal(
        await db.civilAppointment.count({
          where: { ownerId: accounts[1].ownerId },
        }),
        0,
      );
    } finally {
      competing.resolve();
      await first;
    }
    const created = [await first];
    for (let index = 1; index < accounts.length; index++) {
      const preceding = index - 1;
      const [receipt, owned, foreign] = await Promise.all([
        request("create", accounts[index].token, 201, "", inputs[index]),
        request(
          "own-detail",
          accounts[preceding].token,
          200,
          "/" + created[preceding].id,
        ),
        request(
          "foreign-detail-rejected",
          accounts[index].token,
          404,
          "/" + created[preceding].id,
        ),
      ]);
      assert.equal(owned.calendarId, accounts[preceding].calendarId);
      assert.equal(owned.title, inputs[preceding].title);
      assert.ok(!String(foreign).includes(inputs[preceding].title));
      created.push(receipt);
    }
    for (const [index, account] of accounts.entries()) {
      const repeat = await request(
        "idempotent-replay",
        account.token,
        200,
        "",
        inputs[index],
      );
      assert.deepEqual(repeat, created[index]);
      const owned = await request(
        "own-detail",
        account.token,
        200,
        "/" + repeat.id,
      );
      assert.equal(owned.title, inputs[index].title);
      assert.equal(owned.calendarId, account.calendarId);
      assert.equal(
        await db.civilAppointment.count({
          where: { ownerId: account.ownerId },
        }),
        1,
      );
    }
    assert.equal(new Set(created.map(({ id }) => id)).size, 10);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    const where = { ownerId: { in: ownerIds } };
    await db.$transaction([
      db.civilAppointmentRevision.deleteMany({ where }),
      db.civilAppointmentRequest.deleteMany({ where }),
      db.civilAppointmentCategorySet.deleteMany({ where }),
      db.civilAppointment.deleteMany({ where }),
      db.refreshToken.deleteMany({
        where: { session: { userId: { in: ownerIds } } },
      }),
      db.authSession.deleteMany({ where: { userId: { in: ownerIds } } }),
      db.calendar.deleteMany({ where }),
      db.user.deleteMany({ where: { id: { in: ownerIds } } }),
    ]);
  }
});

const memory = process.resourceUsage();
for (const [operation, values] of operations) {
  values.sort((left, right) => left - right);
  console.log(
    JSON.stringify({
      operation,
      count: values.length,
      p50Ms: +values[Math.ceil(values.length * 0.5) - 1].toFixed(3),
      p95Ms: +values[Math.ceil(values.length * 0.95) - 1].toFixed(3),
    }),
  );
}
console.log(
  JSON.stringify({
    status: "PASS",
    arch: process.arch,
    platform: process.platform,
    owners: 10,
    maxRssKiB: memory.maxRSS,
  }),
);
