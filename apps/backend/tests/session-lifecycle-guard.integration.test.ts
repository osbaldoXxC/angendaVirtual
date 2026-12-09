import { randomBytes, randomUUID } from "node:crypto";
import { chmod, mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthHttpApp } from "../src/auth-http-boundary.js";
import { createSessionLifecycleRouter } from "../src/session-lifecycle-http.js";
import {
  digestRefreshToken,
  generateRefreshToken,
} from "../src/refresh-token.js";
import { rotateSessionTokens } from "../src/session-refresh.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1")
  throw new Error("Synthetic database required");
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test")
  throw new Error("Isolated database required");
const prisma = new PrismaClient({
  adapter: new PrismaPg(
    {
      connectionString: url,
      options: "-c search_path=lifecycle_guard_integration",
    },
    { schema: "lifecycle_guard_integration" },
  ),
});
const storeId = randomUUID(),
  dbEpoch = randomUUID(),
  generation = randomUUID();
const sessionId = randomUUID(),
  userId = randomUUID(),
  token = generateRefreshToken();
const origin = "https://agenda.example.invalid",
  key = randomBytes(32);
let directory = "",
  schemaCreated = false;
const journal = () => ({
  prisma,
  directory,
  expectedStoreId: storeId,
  expectedDbEpoch: dbEpoch,
  generation: { storeId, dbEpoch, generation },
});

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "lifecycle-guard-"));
  await chmod(directory, 0o700);
  await writeFile(
    join(directory, "identity.json"),
    JSON.stringify({ version: 1, storeId, dbEpoch }),
    { mode: 0o600 },
  );
  await prisma.$executeRaw`CREATE SCHEMA lifecycle_guard_integration`;
  schemaCreated = true;
  await prisma.$executeRaw`CREATE TABLE experimental_generation_fence (singleton boolean PRIMARY KEY, store_id uuid NOT NULL, db_epoch uuid NOT NULL, generation uuid NOT NULL, state text NOT NULL)`;
  await prisma.$executeRaw`INSERT INTO experimental_generation_fence VALUES (true, ${storeId}::uuid, ${dbEpoch}::uuid, ${generation}::uuid, 'ACTIVE')`;
  await prisma.$executeRaw`CREATE TABLE auth_sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL, expires_at timestamptz NOT NULL, revoked_at timestamptz, containment_action text, access_token_digest text, access_issued_at timestamptz NOT NULL DEFAULT clock_timestamp(), access_expires_at timestamptz NOT NULL DEFAULT clock_timestamp())`;
  await prisma.$executeRaw`CREATE TABLE refresh_tokens (id uuid PRIMARY KEY, session_id uuid NOT NULL, digest text NOT NULL, consumed_at timestamptz, created_at timestamptz NOT NULL DEFAULT clock_timestamp())`;
  await prisma.$executeRaw`INSERT INTO auth_sessions (id, user_id, expires_at, access_token_digest) VALUES (${sessionId}::uuid, ${userId}::uuid, clock_timestamp() + interval '1 hour', 'original')`;
  await prisma.$executeRaw`INSERT INTO refresh_tokens (id, session_id, digest) VALUES (${randomUUID()}::uuid, ${sessionId}::uuid, ${digestRefreshToken(token)})`;
});
afterAll(async () => {
  if (schemaCreated) {
    await prisma.$executeRaw`DROP TABLE IF EXISTS refresh_tokens, auth_sessions, experimental_generation_fence`;
    await prisma.$executeRaw`DROP SCHEMA lifecycle_guard_integration`;
  }
  await prisma.$disconnect();
  if (directory) await rm(directory, { recursive: true, force: true });
  key.fill(0);
});

async function server(
  run: (base: string) => Promise<void>,
  protectedStore = true,
) {
  const app = createAuthHttpApp(
    createSessionLifecycleRouter({
      prisma,
      clock: () => new Date(),
      csrfKey: key,
      isWriteProtected: async () => true,
      channel: { kind: "web", origin },
      ...(protectedStore ? { journal: journal() } : {}),
    }),
  );
  const listener = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    listener.once("listening", resolve);
    listener.once("error", reject);
  });
  const address = listener.address();
  if (!address || typeof address === "string")
    throw new Error("Missing address");
  try {
    await run(`http://127.0.0.1:${address.port}/api/v1/auth`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      listener.close((error) => (error ? reject(error) : resolve())),
    );
  }
}
function request(base: string, route: string, csrf?: string) {
  return fetch(`${base}/${route}`, {
    method: route === "csrf" ? "GET" : "POST",
    headers: {
      Origin: origin,
      Cookie: `__Host-agenda_refresh=${token}`,
      ...(route === "csrf"
        ? {}
        : { "Content-Type": "application/json", "X-Agenda-CSRF": csrf ?? "" }),
    },
    ...(route === "csrf" ? {} : { body: "{}" }),
  });
}
async function snapshot() {
  return {
    session:
      await prisma.$queryRaw`SELECT revoked_at, containment_action, access_token_digest FROM auth_sessions WHERE id = ${sessionId}::uuid`,
    refresh:
      await prisma.$queryRaw`SELECT digest, consumed_at FROM refresh_tokens WHERE session_id = ${sessionId}::uuid`,
  };
}

describe("lifecycle journal guard", () => {
  it("denies absent authority and a pending intent, including after waiting for the journal lock", async () => {
    await server(async (base) => {
      const response = await request(base, "csrf");
      expect(response.status).toBe(503);
      expect(await response.text()).toBe("");
    }, false);
    await expect(
      rotateSessionTokens(prisma, token, new Date()),
    ).rejects.toThrow("Session protection unavailable");
    await server(async (base) => {
      const csrfResponse = await request(base, "csrf");
      expect(csrfResponse.status).toBe(200);
      const csrf = ((await csrfResponse.json()) as { csrfToken: string })
        .csrfToken;
      const before = await snapshot();
      let release!: () => void, locked!: () => void;
      const held = new Promise<void>((resolve) => {
        locked = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const holder = prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(1094927428, 1129074515)`;
        locked();
        await gate;
      });
      await held;
      const waiting = request(base, "csrf");
      try {
        await expect
          .poll(async () => {
            const rows = await prisma.$queryRaw<
              Array<{ n: bigint }>
            >`SELECT count(*)::bigint AS n FROM pg_stat_activity WHERE cardinality(pg_blocking_pids(pid)) > 0 AND query LIKE '%pg_advisory_xact_lock(1094927428, 1129074515)%'`;
            return Number(rows[0]?.n ?? 0);
          })
          .toBeGreaterThan(0);
        const intent = {
          version: 1,
          id: randomUUID(),
          sessionId,
          action: "LOGOUT",
          occurredAt: new Date().toISOString(),
          actorUserId: null,
          actorSessionId: null,
        };
        const path = join(directory, `${intent.id}.json`);
        await writeFile(path, JSON.stringify(intent), { mode: 0o600 });
        release();
        await holder;
        for (const response of [
          await waiting,
          await request(base, "refresh", csrf),
          await request(base, "logout", csrf),
        ]) {
          expect(response.status).toBe(503);
          expect(response.headers.get("set-cookie")).toBeNull();
          expect(await response.text()).toBe("");
        }
        await expect(
          rotateSessionTokens(
            prisma,
            token,
            new Date(),
            journal(),
            async () => true,
          ),
        ).rejects.toThrow("Session protection unavailable");
        expect(await snapshot()).toEqual(before);
        await unlink(path);
      } finally {
        release();
        await holder;
      }
    });
  });
  it("requires RPO authority and rolls back if it is lost after rotation", async () => {
    const before = await snapshot();
    await expect(
      rotateSessionTokens(prisma, token, new Date(), journal()),
    ).rejects.toThrow("Session protection unavailable");
    await expect(
      rotateSessionTokens(
        prisma,
        token,
        new Date(),
        journal(),
        async () => false,
      ),
    ).rejects.toThrow("Session protection unavailable");
    let checks = 0;
    await expect(
      rotateSessionTokens(
        prisma,
        token,
        new Date(),
        journal(),
        async () => ++checks === 1,
      ),
    ).rejects.toThrow("Session protection unavailable");
    expect(checks).toBe(2);
    expect(await snapshot()).toEqual(before);
    const rotated = await rotateSessionTokens(
      prisma,
      token,
      new Date(),
      journal(),
      async () => true,
    );
    expect(rotated?.refreshToken).toBeTruthy();
    expect(rotated?.refreshToken).not.toBe(token);
  });
});
