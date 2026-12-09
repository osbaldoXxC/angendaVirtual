import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { createAuthHttpApp } from "../src/auth-http-boundary.js";
import { createSessionManagementRouter } from "../src/session-management-http.js";
import { chmod, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { type Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ClosureIntentJournal } from "../src/closure-intent-journal.js";
import { digestOpaqueToken, generateOpaqueToken } from "../src/opaque-token.js";
import { ExperimentalSupervisedClosure } from "../src/experimental-supervised-closure.js";
import {
  assertExperimentalJournalGuard,
  durableExperimentalClosure,
  reconcileExperimentalClosures,
} from "../src/durable-experimental-closure.js";
import { ExperimentalAdmissionInterlock } from "../src/experimental-admission-interlock.js";
import { ExperimentalAdmissionSupervisor } from "../src/experimental-admission-supervisor.js";
import {
  sealExperimentalGeneration,
  activateExperimentalGeneration,
} from "../src/experimental-generation-fence.js";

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
      options: "-c search_path=supervised_closure_integration",
    },
    { schema: "supervised_closure_integration" },
  ),
});
let created = false;
const dirs: string[] = [];
const storeId = randomUUID(),
  epoch = randomUUID(),
  generation = randomUUID();
const identity = { storeId, dbEpoch: epoch, generation };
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
  // Test-only harness for historical isolated behavior. The public start stays
  // disabled: no application caller receives this bypass or the supervisor.
  const opened = await ExperimentalAdmissionInterlock.openExisting({
    directory: interlock,
    ...common,
  });
  if (opened.status !== "ok") throw new Error("interlock unavailable");
  const supervisor = new ExperimentalAdmissionSupervisor(opened.value);
  if ((await supervisor.start()).status !== "serving")
    throw new Error("supervisor unavailable");
  const store = {
    prisma,
    directory: journal,
    ...common,
    generation: { ...identity },
  };
  const check = await supervisor.run(async () =>
    (await reconcileExperimentalClosures(store)).status === "clear"
      ? { status: "clear", value: null }
      : { status: "uncertain" },
  );
  if (check.status !== "ok") {
    await supervisor.stop();
    throw new Error("journal unavailable");
  }
  const service = Reflect.construct(ExperimentalSupervisedClosure, [
    supervisor,
    store,
  ]) as ExperimentalSupervisedClosure;
  return { service, journal, interlock, journalOptions: store };
}
beforeAll(async () => {
  await prisma.$executeRaw`CREATE SCHEMA supervised_closure_integration`;
  created = true;
  await prisma.$executeRaw`CREATE TABLE experimental_generation_fence (singleton boolean PRIMARY KEY, store_id uuid NOT NULL, db_epoch uuid NOT NULL, generation uuid NOT NULL, state text NOT NULL)`;
  await prisma.$executeRaw`INSERT INTO experimental_generation_fence VALUES (true, ${storeId}::uuid, ${epoch}::uuid, ${generation}::uuid, 'ACTIVE')`;
  await prisma.$executeRaw`CREATE TABLE users (id uuid PRIMARY KEY)`;
  await prisma.$executeRaw`CREATE TABLE auth_sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL, access_token_digest char(64) NOT NULL UNIQUE, access_expires_at timestamptz NOT NULL, expires_at timestamptz NOT NULL, last_activity_at timestamptz NOT NULL, revoked_at timestamptz, containment_action text)`;
  await prisma.$executeRaw`CREATE TABLE session_security_audit (id uuid PRIMARY KEY, owner_id uuid NOT NULL, session_id uuid NOT NULL, actor_user_id uuid, actor_session_id uuid, action text NOT NULL, occurred_at timestamptz(3) NOT NULL)`;
  await prisma.$executeRaw`CREATE TABLE closure_operation (id uuid PRIMARY KEY, content text NOT NULL, audit_id uuid UNIQUE NOT NULL REFERENCES session_security_audit(id))`;
  await prisma.$executeRaw`CREATE TABLE auth_test_gate (actor uuid PRIMARY KEY, phase text NOT NULL)`;
  await prisma.$executeRaw`CREATE FUNCTION auth_test_wait() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    IF EXISTS (SELECT 1 FROM auth_test_gate g WHERE g.actor = NEW.id AND
      (g.phase = 'before' OR (g.phase = 'after' AND EXISTS (SELECT 1 FROM closure_operation)))) THEN
      PERFORM pg_advisory_xact_lock(1094927428, 12345);
    END IF;
    RETURN NEW;
  END $$`;
  await prisma.$executeRaw`CREATE TRIGGER auth_test_wait BEFORE UPDATE OF last_activity_at ON auth_sessions FOR EACH ROW EXECUTE FUNCTION auth_test_wait()`;
});
afterAll(async () => {
  if (created) {
    await prisma.$executeRaw`DROP TABLE closure_operation, session_security_audit, auth_sessions, users, experimental_generation_fence, auth_test_gate`;
    await prisma.$executeRaw`DROP FUNCTION auth_test_wait()`;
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
it("does not start the experimental assembly while other entries bypass its guard", async () => {
  const journal = await directory(),
    interlock = await directory();
  const common = { expectedStoreId: storeId, expectedDbEpoch: epoch };
  expect(
    await ExperimentalSupervisedClosure.start({
      journal: { prisma, directory: journal, ...common, generation: identity },
      interlock: { directory: interlock, ...common },
    }),
  ).toEqual({ status: "unavailable" });
  expect(await readdir(journal)).toEqual(["identity.json"]);
  expect(await readdir(interlock)).toEqual(["identity.json"]);
});
describe("experimental supervised closure (isolated test harness)", () => {
  it("routes remote closure through the configured authority and fails closed without it", async () => {
    const { service, journalOptions } = await makeService();
    const owner = randomUUID(),
      foreignOwner = randomUUID();
    const token = generateOpaqueToken();
    const actor = await session(owner, token);
    const target = await session(owner, generateOpaqueToken());
    const foreign = await session(foreignOwner, generateOpaqueToken());
    const uncertain = await session(owner, generateOpaqueToken());
    const key = randomBytes(32);
    async function run(
      configured: boolean,
      callback: (base: string) => Promise<void>,
    ) {
      const app = createAuthHttpApp(
        createSessionManagementRouter({
          prisma,
          clock: () => new Date(),
          csrfKey: key,
          channel: { kind: "mobile" },
          journal: journalOptions,
          ...(configured ? { supervisedClosure: service } : {}),
        }),
      );
      const server = app.listen(0, "127.0.0.1");
      try {
        await new Promise<void>((resolve, reject) => {
          server.once("listening", resolve);
          server.once("error", reject);
        });
        const address = server.address();
        if (!address || typeof address === "string")
          throw new Error("missing address");
        await callback(`http://127.0.0.1:${address.port}/api/v1/auth`);
      } finally {
        await new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        );
      }
    }
    const remove = (base: string, id: string, credential = token) =>
      new Promise<{ status: number | undefined }>((resolve, reject) => {
        const request = httpRequest(
          `${base}/sessions/${id}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${credential}` },
          },
          (response) => {
            response.resume();
            response.on("end", () => resolve({ status: response.statusCode }));
          },
        );
        request.on("error", reject);
        request.end();
      });
    try {
      await run(false, async (base) => {
        expect((await remove(base, target)).status).toBe(503);
        expect((await remove(base, foreign)).status).toBe(404);
        expect((await remove(base, actor)).status).toBe(503);
      });
      await run(true, async (base) => {
        expect((await remove(base, target, generateOpaqueToken())).status).toBe(
          401,
        );
        expect((await remove(base, foreign)).status).toBe(404);
        const failed = vi
          .spyOn(service, "revokeRemote")
          .mockResolvedValueOnce({ status: "indeterminate" });
        expect((await remove(base, uncertain)).status).toBe(503);
        failed.mockRestore();
        const pending = await prisma.$queryRaw<
          Array<{ revoked_at: Date | null }>
        >`SELECT revoked_at FROM auth_sessions WHERE id = ${uncertain}::uuid`;
        expect(pending[0]?.revoked_at).toBeNull();
        expect((await remove(base, target)).status).toBe(204);
        expect((await remove(base, target)).status).toBe(404);
      });
      const rows = await prisma.$queryRaw<
        Array<{ revoked_at: Date | null }>
      >`SELECT revoked_at FROM auth_sessions WHERE id = ${target}::uuid`;
      expect(rows[0]?.revoked_at).not.toBeNull();
    } finally {
      key.fill(0);
      await service.stop();
    }
  });
  it("closes the current web and mobile sessions only after durable confirmation", async () => {
    const { service, journalOptions } = await makeService();
    const key = randomBytes(32);
    const origin = "https://agenda.example.invalid";
    async function exercise(channel: "web" | "mobile") {
      const owner = randomUUID(),
        token = generateOpaqueToken();
      const actor = await session(owner, token);
      const app = createAuthHttpApp(
        createSessionManagementRouter({
          prisma,
          clock: () => new Date(),
          csrfKey: key,
          channel:
            channel === "web" ? { kind: "web", origin } : { kind: "mobile" },
          supervisedClosure: service,
          journal: journalOptions,
        }),
      );
      const server = app.listen(0, "127.0.0.1");
      await new Promise<void>((resolve) => server.once("listening", resolve));
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("missing address");
      const csrf = createHmac("sha256", key)
        .update("agenda:session-csrf:v1\0")
        .update(actor)
        .digest("base64url");
      const remove = (valid = true) =>
        new Promise<{ status: number | undefined; cookies: string[] }>(
          (resolve, reject) => {
            const headers =
              channel === "web"
                ? {
                    Origin: origin,
                    Cookie: `__Host-agenda_access=${token}; __Host-agenda_refresh=unused`,
                    "x-agenda-csrf": valid ? csrf : "x".repeat(43),
                  }
                : { Authorization: `Bearer ${token}` };
            const request = httpRequest(
              `http://127.0.0.1:${address.port}/api/v1/auth/sessions/${actor}`,
              { method: "DELETE", headers },
              (response) => {
                response.resume();
                response.on("end", () =>
                  resolve({
                    status: response.statusCode,
                    cookies: response.headers["set-cookie"] ?? [],
                  }),
                );
              },
            );
            request.on("error", reject);
            request.end();
          },
        );
      try {
        if (channel === "web") {
          expect((await remove(false)).status).toBe(403);
          const uncertain = vi
            .spyOn(service, "logoutCurrent")
            .mockResolvedValueOnce({ status: "indeterminate" });
          const response = await remove();
          expect(response.status).toBe(503);
          expect(response.cookies).toHaveLength(0);
          uncertain.mockRestore();
        }
        const response = await remove();
        expect(response.status).toBe(204);
        if (channel === "web") {
          expect(response.cookies).toHaveLength(2);
          expect(response.cookies.join(" ")).toContain("__Host-agenda_access=");
          expect(response.cookies.join(" ")).toContain(
            "__Host-agenda_refresh=",
          );
          expect(
            response.cookies.every((cookie) =>
              cookie.includes("Expires=Thu, 01 Jan 1970"),
            ),
          ).toBe(true);
        } else expect(response.cookies).toHaveLength(0);
        expect((await remove()).status).toBe(401);
        const audit = await prisma.$queryRaw<
          Array<{
            action: string;
            actor_session_id: string;
            session_id: string;
          }>
        >`
          SELECT action, actor_session_id, session_id FROM session_security_audit WHERE session_id = ${actor}::uuid`;
        expect(audit).toEqual([
          { action: "LOGOUT", actor_session_id: actor, session_id: actor },
        ]);
      } finally {
        await new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        );
      }
    }
    try {
      await exercise("web");
      await exercise("mobile");
    } finally {
      key.fill(0);
      await service.stop();
    }
  });
  it("does not report self-closure success when the audit insert fails", async () => {
    const { service, journal, journalOptions } = await makeService();
    const owner = randomUUID(),
      token = generateOpaqueToken(),
      actor = await session(owner, token);
    const key = randomBytes(32);
    const app = createAuthHttpApp(
      createSessionManagementRouter({
        prisma,
        clock: () => new Date(),
        csrfKey: key,
        channel: { kind: "mobile" },
        supervisedClosure: service,
        journal: journalOptions,
      }),
    );
    const server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("missing address");
    await prisma.$executeRaw`ALTER TABLE session_security_audit ADD CONSTRAINT test_reject_logout CHECK (action <> 'LOGOUT') NOT VALID`;
    try {
      const status = await new Promise<number | undefined>(
        (resolve, reject) => {
          const request = httpRequest(
            `http://127.0.0.1:${address.port}/api/v1/auth/sessions/${actor}`,
            { method: "DELETE", headers: { Authorization: `Bearer ${token}` } },
            (response) => {
              response.resume();
              response.on("end", () => resolve(response.statusCode));
            },
          );
          request.on("error", reject);
          request.end();
        },
      );
      expect(status).toBe(503);
      const rows = await prisma.$queryRaw<
        Array<{ revoked_at: Date | null }>
      >`SELECT revoked_at FROM auth_sessions WHERE id = ${actor}::uuid`;
      expect(rows[0]?.revoked_at).toBeNull();
      expect(
        (await readdir(journal)).some(
          (name) => name.endsWith(".json") && name !== "identity.json",
        ),
      ).toBe(true);
    } finally {
      await prisma.$executeRaw`ALTER TABLE session_security_audit DROP CONSTRAINT test_reject_logout`;
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      key.fill(0);
      await service.stop();
    }
  });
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
    const { service, journal, journalOptions } = await makeService();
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
      const authorize = vi.fn(async (tx: Prisma.TransactionClient) => {
        assertExperimentalJournalGuard(tx);
        return false;
      });
      const retry = await durableExperimentalClosure({
        ...journalOptions,
        intent,
        actorAccessTokenDigest: digestOpaqueToken(token),
        authorize,
        apply: (revokeTarget) => revokeTarget(),
      });
      expect(authorize).toHaveBeenCalledOnce();
      expect(retry.status).toBe("unavailable");
      expect(await readdir(journal)).toContain(`${intent.id}.json`);
    } finally {
      spy.mockRestore();
      await service.stop();
    }
  });
  it.each(["before", "after"] as const)(
    "holds the fence through %s authentication activity writes",
    async (phase) => {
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
      // Remove old fixture operations so the after gate identifies this closure.
      await prisma.$executeRaw`DELETE FROM closure_operation`;
      await prisma.$executeRaw`INSERT INTO auth_test_gate VALUES (${actor}::uuid, ${phase})`;
      let release!: () => void,
        ready!: () => void,
        blockerPid = 0;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const locked = new Promise<void>((resolve) => {
        ready = resolve;
      });
      const blocker = prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(1094927428, 12345)`;
        const [row] = await tx.$queryRaw<
          Array<{ pid: number }>
        >`SELECT pg_backend_pid() AS pid`;
        blockerPid = row!.pid;
        ready();
        await gate;
      });
      await locked;
      let sealing: ReturnType<typeof sealExperimentalGeneration> | undefined;
      try {
        const closing = service.revokeRemote({ intent, accessToken: token });
        await expect
          .poll(async () => {
            const rows = await prisma.$queryRaw<
              Array<{ pid: number }>
            >`SELECT pid FROM pg_stat_activity WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))`;
            return rows.length;
          })
          .toBeGreaterThan(0);
        sealing = sealExperimentalGeneration({ prisma, identity });
        await expect
          .poll(async () => {
            const rows = await prisma.$queryRaw<
              Array<{ pid: number }>
            >`SELECT pid FROM pg_stat_activity WHERE cardinality(pg_blocking_pids(pid)) > 0 AND (query LIKE '%experimental_generation_fence%FOR UPDATE%' OR query LIKE '%pg_advisory_xact_lock(1094927428, 1129074515)%')`;
            return rows.length;
          })
          .toBeGreaterThan(0);
        release();
        await blocker;
        const sealed = await sealing;
        expect(sealed.status).toBe("ok");
        expect((await closing).status).toBe(
          phase === "before" ? "indeterminate" : "committed",
        );
        const [after] = await prisma.$queryRaw<
          Array<{ last_activity_at: Date }>
        >`SELECT last_activity_at FROM auth_sessions WHERE id = ${actor}::uuid`;
        expect(
          (await service.revokeRemote({ intent, accessToken: token })).status,
        ).toBe(phase === "before" ? "unavailable" : "indeterminate");
        expect(
          (await service.revokeRemote({ intent, accessToken: token })).status,
        ).toBe("unavailable");
        const [again] = await prisma.$queryRaw<
          Array<{ last_activity_at: Date }>
        >`SELECT last_activity_at FROM auth_sessions WHERE id = ${actor}::uuid`;
        expect(again?.last_activity_at).toEqual(after?.last_activity_at);
        if (sealed.status !== "ok") throw new Error("seal failed");
        expect(
          (
            await activateExperimentalGeneration({
              prisma,
              identity: sealed.value,
              reconcile: async () => true,
            })
          ).status,
        ).toBe("unavailable");
        // Isolated fixture reset for the next independent case, not recovery.
        identity.generation = sealed.value.generation;
        await prisma.$executeRaw`UPDATE experimental_generation_fence SET state = 'ACTIVE' WHERE singleton = true`;
      } finally {
        release();
        await blocker;
        if (sealing) await sealing;
        await prisma.$executeRaw`DELETE FROM auth_test_gate WHERE actor = ${actor}::uuid`;
        await service.stop();
      }
    },
  );
  it("holds the fence through durable commit, rejects old generation and retains the prearmed marker after rotation", async () => {
    const { service, journal, interlock } = await makeService();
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
    let entered!: () => void, release!: () => void;
    const published = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const original = ClosureIntentJournal.prototype.recordAuthorizedIntent;
    const spy = vi
      .spyOn(ClosureIntentJournal.prototype, "recordAuthorizedIntent")
      .mockImplementation(async function (this: ClosureIntentJournal, input) {
        const result = await original.call(this, input);
        entered();
        await gate;
        return result;
      });
    let sealed:
      Awaited<ReturnType<typeof sealExperimentalGeneration>> | undefined;
    try {
      const closing = service.revokeRemote({ intent, accessToken: token });
      await published;
      let done = false;
      const sealing = sealExperimentalGeneration({ prisma, identity }).then(
        (value) => {
          done = true;
          return value;
        },
      );
      await expect
        .poll(async () => {
          const blocked = await prisma.$queryRaw<Array<{ pid: number }>>`
          SELECT pid FROM pg_stat_activity
          WHERE cardinality(pg_blocking_pids(pid)) > 0
            AND (query LIKE '%experimental_generation_fence%FOR UPDATE%' OR query LIKE '%pg_advisory_xact_lock(1094927428, 1129074515)%')`;
          return blocked.length;
        })
        .toBeGreaterThan(0);
      expect(done).toBe(false);
      release();
      sealed = await sealing;
      // Post-commit reconciliation can lose the race with sealing, so the
      // caller may see uncertainty even though the database commit is durable.
      expect(["committed", "indeterminate"]).toContain((await closing).status);
      expect(sealed.status).toBe("ok");
      const [row] = await prisma.$queryRaw<
        Array<{ revoked_at: Date | null }>
      >`SELECT revoked_at FROM auth_sessions WHERE id = ${target}::uuid`;
      expect(row?.revoked_at?.toISOString()).toBe(intent.occurredAt);
      expect(
        (await service.revokeRemote({ intent, accessToken: token })).status,
      ).toBe("unavailable");
    } finally {
      release();
      spy.mockRestore();
      await service.stop();
    }
    if (!sealed || sealed.status !== "ok") throw new Error("seal failed");
    expect(
      (
        await durableExperimentalClosure({
          prisma,
          directory: journal,
          expectedStoreId: storeId,
          expectedDbEpoch: epoch,
          generation: identity,
          intent,
          actorAccessTokenDigest: digestOpaqueToken(token),
          authorize: async () => {
            throw new Error("old generation authorized");
          },
          apply: () => {
            throw new Error("old generation applied");
          },
        })
      ).status,
    ).toBe("unavailable");
    expect(
      (
        await activateExperimentalGeneration({
          prisma,
          identity: sealed.value,
          reconcile: async () => true,
        })
      ).status,
    ).toBe("unavailable");
    const restarted = await ExperimentalSupervisedClosure.start({
      journal: {
        prisma,
        directory: journal,
        expectedStoreId: storeId,
        expectedDbEpoch: epoch,
        generation: sealed.value,
      },
      interlock: {
        directory: interlock,
        expectedStoreId: storeId,
        expectedDbEpoch: epoch,
      },
    });
    expect(restarted.status).toBe("unavailable");
  });
});
