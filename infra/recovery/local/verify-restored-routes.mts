import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { request as httpRequest } from "node:http";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import express from "express";

// The runner mounts this probe beside the backend source inside the verifier.
import { createAssignedAgendaRouter } from "./src/assigned-agenda-http.ts";
import { createPushDevicesRouter } from "./src/push-devices-http.ts";
import { createSessionRouter } from "./src/session-http.ts";
import { digestOpaqueToken } from "./src/opaque-token.ts";

const fixtureValue = (name: string): string => {
  const value = process.env[name];
  assert(value, "Missing fixture value " + name);
  return value;
};
const prisma = new PrismaClient({
  log: ["error"],
  adapter: new PrismaPg({
    host: "/route-socket",
    port: 55432,
    database: "agenda_test",
    user: "postgres",
    password: fixtureValue("RPO_FIXTURE_ROUTE_PASSWORD"),
    max: 2,
  }),
});
const origin = "https://agenda.example.invalid";
const replayedAt = new Date(Number(fixtureValue("RPO_FIXTURE_ROUTE_CLOCK_MS")));
assert(Number.isFinite(replayedAt.valueOf()));
const dependencies = {
  prisma,
  clock: () => replayedAt,
  channel: { kind: "web" as const, origin },
};
const app = express();
app.use("/auth", createSessionRouter(dependencies));
app.use("/assigned", createAssignedAgendaRouter(dependencies));
app.use(
  "/push",
  createPushDevicesRouter({
    prisma,
    clock: dependencies.clock,
    channel: { kind: "mobile" },
    encryptionKey: randomBytes(32),
    digestKey: randomBytes(32),
  }),
);
const server = app.listen(0, "127.0.0.1");

try {
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  const base = "http://127.0.0.1:" + address.port;
  const request = (path: string, tokenName: string) =>
    fetch(base + path, {
      headers: {
        Origin: origin,
        Cookie: "__Host-agenda_access=" + fixtureValue(tokenName),
      },
    });
  const owner = fixtureValue("RPO_FIXTURE_OWNER");
  const appointment = fixtureValue("RPO_FIXTURE_APPOINTMENT");
  const listing = "/assigned/owner/" + owner;
  const detail = listing + "/appointment/" + appointment;

  const revoked = await request("/auth/sessions", "RPO_FIXTURE_TARGET_TOKEN");
  assert.equal(revoked.status, 401);
  assert.equal(await revoked.text(), "");

  const controlDigest = digestOpaqueToken(
    fixtureValue("RPO_FIXTURE_CONTROL_TOKEN"),
  );
  const [control] = await prisma.$queryRaw<Array<{ accepts: boolean }>>`
    SELECT revoked_at IS NULL AND access_expires_at > ${replayedAt}
           AND expires_at > ${replayedAt} AS accepts
    FROM auth_sessions WHERE access_token_digest = ${controlDigest}
  `;
  assert.equal(
    control?.accepts,
    true,
    "Restored control session accepts the bound recovery time",
  );
  const active = await request("/auth/sessions", "RPO_FIXTURE_CONTROL_TOKEN");
  assert.equal(active.status, 200);
  assert.equal((await active.json()).sessions.length, 1);

  const formerAssistant = await request(
    "/auth/sessions",
    "RPO_FIXTURE_ASSISTANT_TOKEN",
  );
  assert.equal(formerAssistant.status, 200);
  await formerAssistant.text();
  for (const path of [listing, detail]) {
    const hidden = await request(path, "RPO_FIXTURE_ASSISTANT_TOKEN");
    assert.equal(hidden.status, 404);
    assert.equal(await hidden.text(), "");
  }

  const allowedList = await request(
    listing,
    "RPO_FIXTURE_CONTROL_ASSISTANT_TOKEN",
  );
  assert.equal(allowedList.status, 200);
  assert.deepEqual(
    (await allowedList.json()).items.map((item: { id: string }) => item.id),
    [appointment],
  );
  const allowedDetail = await request(
    detail,
    "RPO_FIXTURE_CONTROL_ASSISTANT_TOKEN",
  );
  assert.equal(allowedDetail.status, 200);
  assert.equal((await allowedDetail.json()).id, appointment);
  const deletedId = fixtureValue("RPO_FIXTURE_DELETED_APPOINTMENT");
  const deletedDetail = await request(
    listing + "/appointment/" + deletedId,
    "RPO_FIXTURE_CONTROL_ASSISTANT_TOKEN",
  );
  assert.equal(deletedDetail.status, 404);
  assert.equal(await deletedDetail.text(), "");
  console.log(
    "AUTHORITY_RECOVERED_DELETION_ROUTES appointment=404 list=excluded control=200",
  );
  console.log(
    "AUTHORITY_RECOVERED_ROUTES_DENIED session=401 link=404 controls=200",
  );
  const deviceId = fixtureValue("RPO_FIXTURE_PUSH_DEVICE");
  const body = JSON.stringify({ deviceId });
  // The native channel requires requests without browser fetch metadata.
  const revokeDevice = (tokenName: string) =>
    new Promise<{ status: number | undefined; body: string }>(
      (resolve, reject) => {
        const request = httpRequest(
          base + "/push/revoke",
          {
            method: "POST",
            headers: {
              Authorization: "Bearer " + fixtureValue(tokenName),
              "Content-Type": "application/json",
              "Content-Length": Buffer.byteLength(body),
            },
          },
          (response) => {
            response.setEncoding("utf8");
            let responseBody = "";
            response.on("data", (chunk: string) => {
              responseBody += chunk;
            });
            response.once("error", reject);
            response.once("end", () =>
              resolve({ status: response.statusCode, body: responseBody }),
            );
          },
        );
        request.once("error", reject);
        request.end(body);
      },
    );
  const unauthorizedDevice = await revokeDevice("RPO_FIXTURE_TARGET_TOKEN");
  assert.equal(unauthorizedDevice.status, 401);
  assert.equal(unauthorizedDevice.body, "");
  for (let attempt = 0; attempt < 2; attempt++) {
    const repeatedRevoke = await revokeDevice("RPO_FIXTURE_CONTROL_TOKEN");
    assert.equal(repeatedRevoke.status, 204);
    assert.equal(repeatedRevoke.body, "");
  }

  const explicit = fixtureValue("RPO_FIXTURE_PUSH_EXPLICIT");
  const pushControl = fixtureValue("RPO_FIXTURE_PUSH_CONTROL");
  const [push] = await prisma.$queryRaw<
    Array<{
      target_cleared: boolean;
      control_active: boolean;
      audit_count: number;
    }>
  >`
    SELECT EXISTS (
      SELECT 1 FROM push_devices
      WHERE id = ${explicit}::uuid AND revoked_at IS NOT NULL
        AND token_digest IS NULL AND token_ciphertext IS NULL
        AND token_nonce IS NULL AND token_tag IS NULL
    ) AS target_cleared, EXISTS (
      SELECT 1 FROM push_devices
      WHERE id = ${pushControl}::uuid AND device_id = ${deviceId}::uuid
        AND revoked_at IS NULL
    ) AS control_active, (
      SELECT count(*)::integer FROM push_device_audit
      WHERE push_device_id = ${explicit}::uuid AND operation = 'REVOKE'
    ) AS audit_count
  `;
  assert.deepEqual(push, {
    target_cleared: true,
    control_active: true,
    audit_count: 1,
  });
  console.log(
    "AUTHORITY_RECOVERED_PUSH_ROUTES revoked_session=401 repeat=204 control=active audit=1",
  );
} finally {
  try {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  } finally {
    await prisma.$disconnect();
  }
}
