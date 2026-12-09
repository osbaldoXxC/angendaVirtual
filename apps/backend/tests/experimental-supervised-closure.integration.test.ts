import { randomUUID } from "node:crypto";
import { chmod, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ClosureIntentJournal } from "../src/closure-intent-journal.js";
import { digestOpaqueToken, generateOpaqueToken } from "../src/opaque-token.js";
import { ExperimentalSupervisedClosure } from "../src/experimental-supervised-closure.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1")
  throw new Error("Synthetic database required");
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test")
  throw new Error("Isolated database required");
const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: url,
    options: "-c search_path=supervised_closure_integration",
  }),
});
let created = false;
const dirs: string[] = [];
const storeId = randomUUID(),
  epoch = randomUUID();
async function directory() {
  const dir = await mkdtemp(join(tmpdir(), "supervised-closure-"));
  dirs.push(dir);
  await chmod(dir, 0o700);
  await writeFile(
    join(dir, "identity.json"),
    JSON.stringify({ version: 1, storeId, dbEpoch: epoch }),
    { mode: 0o600 },
  );
  return dir;
}
async function makeService() {
  const journal = await directory(),
    interlock = await directory();
  const common = { expectedStoreId: storeId, expectedDbEpoch: epoch };
  const result = await ExperimentalSupervisedClosure.start({
    journal: { prisma, directory: journal, ...common },
    interlock: { directory: interlock, ...common },
  });
  if (result.status !== "serving") throw new Error("start failed");
  return { service: result.value, journal, interlock };
}
beforeAll(async () => {
  await prisma.$executeRaw`CREATE SCHEMA supervised_closure_integration`;
  created = true;
  await prisma.$executeRaw`CREATE TABLE users (id uuid PRIMARY KEY)`;
  await prisma.$executeRaw`CREATE TABLE auth_sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL, access_token_digest char(64) NOT NULL UNIQUE, access_expires_at timestamptz NOT NULL, expires_at timestamptz NOT NULL, last_activity_at timestamptz NOT NULL, revoked_at timestamptz, containment_action text)`;
  await prisma.$executeRaw`CREATE TABLE session_security_audit (id uuid PRIMARY KEY, owner_id uuid NOT NULL, session_id uuid NOT NULL, actor_user_id uuid, actor_session_id uuid, action text NOT NULL, occurred_at timestamptz(3) NOT NULL)`;
  await prisma.$executeRaw`CREATE TABLE closure_operation (id uuid PRIMARY KEY, content text NOT NULL, audit_id uuid UNIQUE NOT NULL REFERENCES session_security_audit(id))`;
});
afterAll(async () => {
  if (created) {
    await prisma.$executeRaw`DROP TABLE closure_operation, session_security_audit, auth_sessions, users`;
    await prisma.$executeRaw`DROP SCHEMA supervised_closure_integration`;
  }
  await prisma.$disconnect();
  for (const dir of dirs) await rm(dir, { recursive: true, force: true });
});
async function session(owner: string, token: string) {
  const id = randomUUID(),
    digest = digestOpaqueToken(token),
    expiration = new Date(Date.now() + 600_000);
  await prisma.$executeRaw`INSERT INTO users (id) VALUES (${owner}::uuid) ON CONFLICT DO NOTHING`;
  await prisma.$executeRaw`INSERT INTO auth_sessions (id, user_id, access_token_digest, access_expires_at, expires_at, last_activity_at) VALUES (${id}::uuid, ${owner}::uuid, ${digest}, ${expiration}, ${expiration}, now())`;
  return id;
}
describe("experimental supervised closure", () => {
  it("authorizes, commits and acknowledges; late retry still authenticates", async () => {
    const { service, journal, interlock } = await makeService();
    const owner = randomUUID(),
      token = generateOpaqueToken(),
      actor = await session(owner, token),
      target = await session(owner, generateOpaqueToken());
    const intent = {
      id: randomUUID(),
      sessionId: target,
      action: "REMOTE_REVOKE" as const,
      occurredAt: new Date().toISOString(),
      actorUserId: owner,
      actorSessionId: actor,
    };
    expect(
      (
        await service.revokeRemote({
          intent,
          accessToken: generateOpaqueToken(),
        })
      ).status,
    ).toBe("declined");
    expect(
      (await service.revokeRemote({ intent, accessToken: token })).status,
    ).toBe("committed");
    expect(await readdir(journal)).toEqual(["identity.json"]);
    expect(
      (
        await service.revokeRemote({
          intent,
          accessToken: generateOpaqueToken(),
        })
      ).status,
    ).toBe("declined");
    expect(
      (await service.revokeRemote({ intent, accessToken: token })).status,
    ).toBe("committed");
    const rows = await prisma.$queryRaw<
      Array<{ revoked_at: Date | null }>
    >`SELECT revoked_at FROM auth_sessions WHERE id = ${target}::uuid`;
    expect(rows[0]?.revoked_at?.toISOString()).toBe(intent.occurredAt);
    await service.stop();
    expect(await readdir(interlock)).toContain("armed");
    expect(
      (await service.revokeRemote({ intent, accessToken: token })).status,
    ).toBe("unavailable");
  });
  it("rejects another owner's target and poisons on loss of marker", async () => {
    const { service, interlock } = await makeService();
    const owner = randomUUID(),
      token = generateOpaqueToken(),
      actor = await session(owner, token),
      target = await session(randomUUID(), generateOpaqueToken());
    const intent = {
      id: randomUUID(),
      sessionId: target,
      action: "REMOTE_REVOKE" as const,
      occurredAt: new Date().toISOString(),
      actorUserId: owner,
      actorSessionId: actor,
    };
    expect(
      (await service.revokeRemote({ intent, accessToken: token })).status,
    ).toBe("declined");
    await rm(join(interlock, "armed"), { recursive: true });
    expect(
      (await service.revokeRemote({ intent, accessToken: token })).status,
    ).toBe("indeterminate");
    expect(
      (await service.revokeRemote({ intent, accessToken: token })).status,
    ).toBe("unavailable");
    await service.stop();
  });
  it("rejects concurrent work while the first operation waits on PostgreSQL", async () => {
    const { service } = await makeService();
    const owner = randomUUID(),
      token = generateOpaqueToken();
    const actor = await session(owner, token),
      target = await session(owner, generateOpaqueToken());
    const intent = {
      id: randomUUID(),
      sessionId: target,
      action: "REMOTE_REVOKE" as const,
      occurredAt: new Date().toISOString(),
      actorUserId: owner,
      actorSessionId: actor,
    };
    let release!: () => void, locked!: () => void;
    const acquired = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const blocker = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM auth_sessions WHERE id = ${actor}::uuid FOR UPDATE`;
      locked();
      await hold;
    });
    await acquired;
    const first = service.revokeRemote({ intent, accessToken: token });
    const second = await service.revokeRemote({ intent, accessToken: token });
    expect(second.status).toBe("busy");
    release();
    await blocker;
    expect((await first).status).toBe("committed");
    await service.stop();
  });
  it("revalidates actor expiration after waiting for the target", async () => {
    const { service } = await makeService();
    const owner = randomUUID(),
      token = generateOpaqueToken();
    const actor = await session(owner, token),
      target = await session(owner, generateOpaqueToken());
    const intent = {
      id: randomUUID(),
      sessionId: target,
      action: "REMOTE_REVOKE" as const,
      occurredAt: new Date().toISOString(),
      actorUserId: owner,
      actorSessionId: actor,
    };
    const deadline = new Date(Date.now() + 2000);
    await prisma.$executeRaw`UPDATE auth_sessions SET access_expires_at = ${deadline} WHERE id = ${actor}::uuid`;
    let attempt: ReturnType<typeof service.revokeRemote> | undefined;
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM auth_sessions WHERE id = ${target}::uuid FOR UPDATE`;
      const [blocker] = await tx.$queryRaw<
        Array<{ pid: number }>
      >`SELECT pg_backend_pid() AS pid`;
      if (!blocker) throw new Error("No lock holder");
      attempt = service.revokeRemote({ intent, accessToken: token });
      await expect
        .poll(async () => {
          const rows = await prisma.$queryRaw<Array<{ pid: number }>>`
          SELECT pid FROM pg_stat_activity WHERE ${blocker.pid}::int = ANY(pg_blocking_pids(pid))`;
          return rows.length;
        })
        .toBe(1);
      await tx.$executeRaw`SELECT pg_sleep_until(${deadline})`;
    });
    expect((await attempt)?.status).toBe("declined");
    const [row] = await prisma.$queryRaw<Array<{ revoked_at: Date | null }>>`
      SELECT revoked_at FROM auth_sessions WHERE id = ${target}::uuid`;
    expect(row?.revoked_at).toBeNull();
    await service.stop();
  });
  it("leaves the intent pending when access expires during durable publication", async () => {
    const { service, journal } = await makeService();
    const owner = randomUUID(),
      token = generateOpaqueToken();
    const actor = await session(owner, token);
    const target = await session(owner, generateOpaqueToken());
    const intent = {
      id: randomUUID(),
      sessionId: target,
      action: "REMOTE_REVOKE" as const,
      occurredAt: new Date().toISOString(),
      actorUserId: owner,
      actorSessionId: actor,
    };
    const [row] = await prisma.$queryRaw<Array<{ deadline: Date }>>`
      UPDATE auth_sessions SET access_expires_at = clock_timestamp() + interval '3 seconds'
      WHERE id = ${actor}::uuid RETURNING access_expires_at AS deadline`;
    if (!row) throw new Error("Actor missing");
    const original = ClosureIntentJournal.prototype.recordAuthorizedIntent;
    const spy = vi
      .spyOn(ClosureIntentJournal.prototype, "recordAuthorizedIntent")
      .mockImplementation(async function (this: ClosureIntentJournal, input) {
        const result = await original.call(this, input);
        await prisma.$executeRaw`SELECT pg_sleep_until(${row.deadline})`;
        return result;
      });
    try {
      expect(
        (await service.revokeRemote({ intent, accessToken: token })).status,
      ).toBe("indeterminate");
      const [targetState] = await prisma.$queryRaw<
        Array<{ revoked_at: Date | null }>
      >`
        SELECT revoked_at FROM auth_sessions WHERE id = ${target}::uuid`;
      expect(targetState?.revoked_at).toBeNull();
      expect(
        await prisma.$queryRaw`SELECT id FROM session_security_audit WHERE session_id = ${target}::uuid`,
      ).toEqual([]);
      expect(
        await prisma.$queryRaw`SELECT id FROM closure_operation WHERE id = ${intent.id}::uuid`,
      ).toEqual([]);
      expect(await readdir(journal)).toContain(`${intent.id}.json`);
    } finally {
      spy.mockRestore();
      await service.stop();
    }
  });
});
