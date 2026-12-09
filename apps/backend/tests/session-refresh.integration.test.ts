import { randomUUID } from "node:crypto";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withExperimentalJournalGuard } from "../src/durable-experimental-closure.js";
import { generateOpaqueToken } from "../src/opaque-token.js";
import { rotateSessionTokens } from "../src/session-refresh.js";
import {
  authenticateAccessToken,
  issueAuthenticatedSession,
} from "../src/session-tokens.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1") {
  throw new Error("Synthetic database consent and DATABASE_URL are required");
}
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test") {
  throw new Error(
    "Integration tests require the isolated local agenda_test database",
  );
}
const prisma = new PrismaClient({
  adapter: new PrismaPg(
    {
      connectionString: url,
      options: "-c search_path=refresh_guard_integration",
    },
    { schema: "refresh_guard_integration" },
  ),
});
const storeId = randomUUID(),
  dbEpoch = randomUUID(),
  generation = randomUUID();
let directory = "",
  schemaCreated = false;
const journal = () => ({
  prisma,
  directory,
  expectedStoreId: storeId,
  expectedDbEpoch: dbEpoch,
  generation: { storeId, dbEpoch, generation },
});
async function guarded<T>(
  work: Parameters<typeof withExperimentalJournalGuard<T>>[0]["work"],
): Promise<T> {
  const result = await withExperimentalJournalGuard({ ...journal(), work });
  if (result.status !== "ok") throw new Error("Guard unavailable");
  return result.value;
}
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "refresh-guard-"));
  await chmod(directory, 0o700);
  await writeFile(
    join(directory, "identity.json"),
    JSON.stringify({ version: 1, storeId, dbEpoch }),
    { mode: 0o600 },
  );
  await prisma.$executeRaw`CREATE SCHEMA refresh_guard_integration`;
  schemaCreated = true;
  await prisma.$executeRaw`CREATE TABLE experimental_generation_fence (singleton boolean PRIMARY KEY, store_id uuid NOT NULL, db_epoch uuid NOT NULL, generation uuid NOT NULL, state text NOT NULL)`;
  await prisma.$executeRaw`INSERT INTO experimental_generation_fence VALUES (true, ${storeId}::uuid, ${dbEpoch}::uuid, ${generation}::uuid, 'ACTIVE')`;
  await prisma.$executeRaw`CREATE TABLE users (id uuid PRIMARY KEY, recovery_initial_issued_at timestamptz)`;
  await prisma.$executeRaw`CREATE TABLE auth_sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL, refresh_family_id uuid NOT NULL, device_label text, access_token_digest text NOT NULL, access_issued_at timestamptz NOT NULL, access_expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL, last_activity_at timestamptz NOT NULL, expires_at timestamptz NOT NULL, revoked_at timestamptz, containment_action text, containment_at timestamptz, containment_actor_user_id uuid, containment_actor_session_id uuid)`;
  await prisma.$executeRaw`CREATE TABLE refresh_tokens (id uuid PRIMARY KEY, session_id uuid NOT NULL, digest text NOT NULL, created_at timestamptz NOT NULL, consumed_at timestamptz)`;
  await prisma.$executeRaw`CREATE TABLE session_security_audit (id uuid PRIMARY KEY, owner_id uuid NOT NULL, session_id uuid NOT NULL, actor_user_id uuid, actor_session_id uuid, action text NOT NULL, occurred_at timestamptz NOT NULL)`;
});
afterAll(async () => {
  if (schemaCreated) {
    await prisma.$executeRaw`DROP TABLE IF EXISTS session_security_audit, refresh_tokens, auth_sessions, users, experimental_generation_fence`;
    await prisma.$executeRaw`DROP SCHEMA refresh_guard_integration`;
  }
  await prisma.$disconnect();
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function createUser(): Promise<string> {
  const userId = randomUUID();
  await prisma.user.create({ data: { id: userId } });
  return userId;
}

async function issue(userId: string, now: Date) {
  return guarded((transaction) =>
    issueAuthenticatedSession(transaction, userId, null, now),
  );
}

async function authenticate(token: unknown) {
  return guarded((transaction) =>
    authenticateAccessToken(transaction, token, new Date()),
  );
}

async function rotate(token: unknown, now = new Date()) {
  return rotateSessionTokens(prisma, token, now, journal(), async () => true);
}

describe("refresh rotation and replay detection", () => {
  it("rotates once, preserves absolute expiry and revokes on replay", async () => {
    const userId = await createUser();
    const now = new Date();
    const issued = await issue(userId, now);
    expect(issued.status).toBe("issued");
    if (issued.status !== "issued") return;
    const originalExpiry = (
      await prisma.authSession.findUniqueOrThrow({
        where: { id: issued.sessionId },
      })
    ).expiresAt;

    const rotated = await rotate(
      issued.refreshToken,
      new Date(now.getTime() + 1000),
    );
    expect(rotated).not.toBeNull();
    if (rotated === null) return;
    expect(await authenticate(issued.accessToken)).toBeNull();
    expect(await authenticate(rotated.accessToken)).not.toBeNull();
    expect(
      (
        await prisma.authSession.findUniqueOrThrow({
          where: { id: issued.sessionId },
        })
      ).expiresAt,
    ).toEqual(originalExpiry);

    expect(await rotate(issued.refreshToken)).toBeNull();
    expect(
      (
        await prisma.authSession.findUniqueOrThrow({
          where: { id: issued.sessionId },
        })
      ).revokedAt,
    ).not.toBeNull();
    expect(await authenticate(rotated.accessToken)).toBeNull();
  });

  it("rejects malformed, unknown and expired refresh tokens", async () => {
    expect(await rotate(42)).toBeNull();
    expect(await rotate("malformed-token")).toBeNull();
    expect(await rotate(generateOpaqueToken())).toBeNull();
    const userId = await createUser();
    const now = new Date();
    const issued = await issue(userId, now);
    expect(issued.status).toBe("issued");
    if (issued.status !== "issued") return;
    expect(
      await rotate(
        issued.refreshToken,
        new Date(now.getTime() + 30 * 86400_000),
      ),
    ).toBeNull();
  });

  it("serializes concurrent reuse as replay and revokes the family", async () => {
    const userId = await createUser();
    const issued = await issue(userId, new Date());
    expect(issued.status).toBe("issued");
    if (issued.status !== "issued") return;

    const results = await Promise.all([
      rotate(issued.refreshToken),
      rotate(issued.refreshToken),
    ]);
    expect(results.filter((result) => result !== null)).toHaveLength(1);
    expect(
      (
        await prisma.authSession.findUniqueOrThrow({
          where: { id: issued.sessionId },
        })
      ).revokedAt,
    ).not.toBeNull();
  });
  it("contains replay regardless of RPO, including failed audit", async () => {
    for (const failAudit of [false, true]) {
      const user = await createUser();
      const issued = await issue(user, new Date());
      if (issued.status !== "issued") throw new Error("Session not issued");
      const rotated = await rotate(issued.refreshToken);
      if (!rotated) throw new Error("Session not rotated");
      if (failAudit)
        await prisma.$executeRaw`ALTER TABLE session_security_audit ADD CONSTRAINT reject_replay CHECK (action <> 'REFRESH_REPLAY') NOT VALID`;
      let calls = 0;
      try {
        const replay = rotateSessionTokens(
          prisma,
          issued.refreshToken,
          new Date(),
          journal(),
          async () => ++calls === 1,
        );
        if (failAudit) await expect(replay).rejects.toThrow();
        else expect(await replay).toBeNull();
        expect(calls).toBe(0);
        const [session] = await prisma.$queryRaw<
          Array<{ containment_action: string | null; revoked_at: Date | null }>
        >`SELECT containment_action, revoked_at FROM auth_sessions WHERE id = ${issued.sessionId}::uuid`;
        if (failAudit) {
          expect(session?.containment_action).toBe("REFRESH_REPLAY");
          expect(session?.revoked_at).toBeNull();
        } else expect(session?.revoked_at).not.toBeNull();
        expect(await authenticate(rotated.accessToken)).toBeNull();
        expect(
          await rotateSessionTokens(
            prisma,
            rotated.refreshToken,
            new Date(),
            journal(),
            async () => false,
          ),
        ).toBeNull();
      } finally {
        if (failAudit)
          await prisma.$executeRaw`ALTER TABLE session_security_audit DROP CONSTRAINT reject_replay`;
      }
    }
    const user = await createUser();
    const issued = await issue(user, new Date());
    if (issued.status !== "issued") throw new Error("Session not issued");
    await rotate(issued.refreshToken);
    expect(
      await rotateSessionTokens(
        prisma,
        issued.refreshToken,
        new Date(),
        journal(),
        async () => false,
      ),
    ).toBeNull();
    expect(
      (
        await prisma.authSession.findUniqueOrThrow({
          where: { id: issued.sessionId },
        })
      ).revokedAt,
    ).not.toBeNull();
  });
});
