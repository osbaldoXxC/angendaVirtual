import { randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { createAuthHttpApp } from "../src/auth-http-boundary.js";
import { createSessionManagementRouter } from "../src/session-management-http.js";
import { execFile } from "node:child_process";
import {
  chmod,
  mkdtemp,
  readFile,
  readdir,
  rm,
  unlink,
  writeFile,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import ts from "typescript";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  durableExperimentalClosure,
  reconcileExperimentalClosures,
  withExperimentalJournalGuard,
} from "../src/durable-experimental-closure.js";
import {
  authenticateAccessToken,
  listOwnedActiveSessions,
} from "../src/session-tokens.js";
import { digestOpaqueToken, generateOpaqueToken } from "../src/opaque-token.js";
import { sealExperimentalGeneration } from "../src/experimental-generation-fence.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1")
  throw new Error("Synthetic database required");
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test")
  throw new Error("Isolated database required");
const pgOptions = "-c search_path=closure_durable_integration";
const prisma = new PrismaClient({
  adapter: new PrismaPg(
    { connectionString: url, options: pgOptions },
    { schema: "closure_durable_integration" },
  ),
});
const storeId = randomUUID(),
  dbEpoch = randomUUID(),
  generation = randomUUID(),
  ownerId = randomUUID();
let directory = "";
let schemaCreated = false;
const intent = () => ({
  id: randomUUID(),
  sessionId: randomUUID(),
  action: "LOGOUT" as const,
  occurredAt: "2026-12-08T00:00:00.000Z",
  actorUserId: null,
  actorSessionId: null,
});
const options = () => ({
  prisma,
  directory,
  expectedStoreId: storeId,
  expectedDbEpoch: dbEpoch,
  generation: { storeId, dbEpoch, generation },
});
const execute = (
  item: ReturnType<typeof intent>,
  extra: Partial<Parameters<typeof durableExperimentalClosure>[0]> = {},
) =>
  durableExperimentalClosure({
    ...options(),
    intent: item,
    authorize: async () => true,
    apply: (revokeTarget) => revokeTarget(),
    ...extra,
  });

async function createSession(item: ReturnType<typeof intent>, owner = ownerId) {
  await prisma.$executeRaw`INSERT INTO auth_sessions (id, user_id) VALUES (${item.sessionId}::uuid, ${owner}::uuid)`;
  return item;
}

function revocation(item: ReturnType<typeof intent>) {
  return prisma.$queryRaw`SELECT revoked_at FROM auth_sessions WHERE id = ${item.sessionId}::uuid`;
}

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "closure-durable-"));
  await chmod(directory, 0o700);
  await writeFile(
    join(directory, "identity.json"),
    JSON.stringify({ version: 1, storeId, dbEpoch }),
    { mode: 0o600 },
  );
  await prisma.$executeRaw`CREATE SCHEMA closure_durable_integration`;
  schemaCreated = true;
  await prisma.$executeRaw`CREATE TABLE experimental_generation_fence (singleton boolean PRIMARY KEY, store_id uuid NOT NULL, db_epoch uuid NOT NULL, generation uuid NOT NULL, state text NOT NULL)`;
  await prisma.$executeRaw`CREATE TABLE users (id uuid PRIMARY KEY)`;
  await prisma.$executeRaw`INSERT INTO users VALUES (${ownerId}::uuid)`;
  await prisma.$executeRaw`CREATE TABLE session_security_audit (id uuid PRIMARY KEY, owner_id uuid NOT NULL, session_id uuid NOT NULL, actor_user_id uuid, actor_session_id uuid, action text NOT NULL, occurred_at timestamptz(3) NOT NULL)`;
  await prisma.$executeRaw`CREATE TABLE closure_operation (id uuid PRIMARY KEY, content text NOT NULL, audit_id uuid UNIQUE NOT NULL REFERENCES session_security_audit(id))`;
  await prisma.$executeRaw`CREATE TABLE auth_sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL, revoked_at timestamptz(3), expires_at timestamptz(3) NOT NULL DEFAULT (clock_timestamp() + interval '1 hour'), containment_action text)`;
  await prisma.$executeRaw`ALTER TABLE auth_sessions ADD COLUMN access_token_digest text, ADD COLUMN access_expires_at timestamptz, ADD COLUMN last_activity_at timestamptz`;
  await prisma.$executeRaw`ALTER TABLE auth_sessions ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(), ADD COLUMN device_label text`;
});
beforeEach(async () => {
  await prisma.$executeRaw`DELETE FROM experimental_generation_fence`;
  await prisma.$executeRaw`INSERT INTO experimental_generation_fence VALUES (true, ${storeId}::uuid, ${dbEpoch}::uuid, ${generation}::uuid, 'ACTIVE')`;
  for (const name of await readdir(directory))
    if (name !== "identity.json") await unlink(join(directory, name));
  await prisma.$executeRaw`DELETE FROM closure_operation`;
  await prisma.$executeRaw`DELETE FROM session_security_audit`;
  await prisma.$executeRaw`DELETE FROM auth_sessions`;
});
afterAll(async () => {
  if (schemaCreated) {
    await prisma.$executeRaw`DROP TABLE IF EXISTS closure_operation, session_security_audit, auth_sessions, users, experimental_generation_fence`;
    await prisma.$executeRaw`DROP SCHEMA closure_durable_integration`;
  }
  await prisma.$disconnect();
  if (directory) await rm(directory, { recursive: true, force: true });
});

describe("durable experimental closure", () => {
  it("guards session management and direct services against pending and sealed authority", async () => {
    const item = await createSession(intent());
    const token = generateOpaqueToken();
    const initial = new Date("2026-01-01T00:00:00.000Z");
    await prisma.$executeRaw`UPDATE auth_sessions SET access_token_digest = ${digestOpaqueToken(token)}, access_expires_at = clock_timestamp() + interval '1 hour', last_activity_at = ${initial} WHERE id = ${item.sessionId}::uuid`;
    const app = createAuthHttpApp(
      createSessionManagementRouter({
        prisma,
        clock: () => new Date(),
        csrfKey: Buffer.alloc(32),
        channel: { kind: "mobile" },
        journal: options(),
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
      const get = () =>
        new Promise<{ status: number | undefined }>((resolve, reject) => {
          const request = httpRequest(
            `http://127.0.0.1:${address.port}/api/v1/auth/sessions`,
            {
              headers: { Authorization: `Bearer ${token}` },
            },
            (response) => {
              response.resume();
              response.on("end", () =>
                resolve({ status: response.statusCode }),
              );
            },
          );
          request.on("error", reject);
          request.end();
        });
      expect(
        await withExperimentalJournalGuard({
          ...options(),
          work: (tx) => listOwnedActiveSessions(tx, ownerId, new Date()),
        }),
      ).toMatchObject({ status: "ok" });
      expect((await get()).status).toBe(200);
      await expect(
        prisma.$transaction((tx) =>
          authenticateAccessToken(tx, token, new Date()),
        ),
      ).rejects.toThrow();
      await expect(
        prisma.$transaction((tx) =>
          listOwnedActiveSessions(tx, ownerId, new Date()),
        ),
      ).rejects.toThrow();
      await prisma.$executeRaw`ALTER TABLE session_security_audit ADD CONSTRAINT reject_audit CHECK (action <> 'LOGOUT') NOT VALID`;
      try {
        expect((await execute(item)).status).toBe("indeterminate");
      } finally {
        await prisma.$executeRaw`ALTER TABLE session_security_audit DROP CONSTRAINT reject_audit`;
      }
      const before =
        await prisma.$queryRaw`SELECT last_activity_at FROM auth_sessions WHERE id = ${item.sessionId}::uuid`;
      expect((await get()).status).toBe(503);
      expect(
        (
          await withExperimentalJournalGuard({
            ...options(),
            work: (tx) => authenticateAccessToken(tx, token, new Date()),
          })
        ).status,
      ).toBe("unavailable");
      expect(
        (
          await withExperimentalJournalGuard({
            ...options(),
            work: (tx) => listOwnedActiveSessions(tx, ownerId, new Date()),
          })
        ).status,
      ).toBe("unavailable");
      expect(
        await prisma.$queryRaw`SELECT last_activity_at FROM auth_sessions WHERE id = ${item.sessionId}::uuid`,
      ).toEqual(before);
      await unlink(join(directory, `${item.id}.json`));
      await prisma.$executeRaw`UPDATE experimental_generation_fence SET state = 'SEALED'`;
      expect((await get()).status).toBe(503);
      expect(
        await prisma.$queryRaw`SELECT last_activity_at FROM auth_sessions WHERE id = ${item.sessionId}::uuid`,
      ).toEqual(before);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
  it("holds journal advisory and generation fence through guarded work", async () => {
    let release!: () => void, entered!: () => void;
    const ready = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const guarded = withExperimentalJournalGuard({
      ...options(),
      work: async () => {
        entered();
        await gate;
        return true;
      },
    });
    await ready;
    try {
      const [lock] = await prisma.$queryRaw<
        Array<{ acquired: boolean }>
      >`SELECT pg_try_advisory_xact_lock(1094927428, 1129074515) AS acquired`;
      expect(lock?.acquired).toBe(false);
      let sealed = false;
      const sealing = sealExperimentalGeneration({
        prisma,
        identity: options().generation,
      }).then((result) => {
        sealed = true;
        return result;
      });
      await expect
        .poll(async () => {
          const rows = await prisma.$queryRaw<
            Array<{ pid: number }>
          >`SELECT pid FROM pg_stat_activity WHERE cardinality(pg_blocking_pids(pid)) > 0 AND query LIKE '%pg_advisory_xact_lock(1094927428, 1129074515)%'`;
          return rows.length;
        })
        .toBeGreaterThan(0);
      expect(sealed).toBe(false);
      release();
      expect((await guarded).status).toBe("ok");
      expect((await sealing).status).toBe("ok");
    } finally {
      release();
      await guarded;
    }
  });
  it("rejects guarded authentication after audit failure and when sealed", async () => {
    const item = await createSession(intent());
    const token = generateOpaqueToken();
    await prisma.$executeRaw`UPDATE auth_sessions SET access_token_digest = ${digestOpaqueToken(token)}, access_expires_at = clock_timestamp() + interval '1 hour', last_activity_at = clock_timestamp() WHERE id = ${item.sessionId}::uuid`;
    const authenticate = () =>
      withExperimentalJournalGuard({
        ...options(),
        work: (tx) => authenticateAccessToken(tx, token, () => new Date()),
      });
    expect((await authenticate()).status).toBe("ok");
    await prisma.$executeRaw`ALTER TABLE session_security_audit ADD CONSTRAINT reject_audit CHECK (action <> 'LOGOUT') NOT VALID`;
    try {
      expect((await execute(item)).status).toBe("indeterminate");
    } finally {
      await prisma.$executeRaw`ALTER TABLE session_security_audit DROP CONSTRAINT reject_audit`;
    }
    expect(await revocation(item)).toEqual([{ revoked_at: null }]);
    expect(await readdir(directory)).toContain(`${item.id}.json`);
    expect((await authenticate()).status).toBe("unavailable");
    await unlink(join(directory, `${item.id}.json`)); // isolated fixture cleanup only
    await prisma.$executeRaw`UPDATE experimental_generation_fence SET state = 'SEALED'`;
    expect((await authenticate()).status).toBe("unavailable");
  });
  it("rejects missing or sealed generation without publishing or authorizing", async () => {
    const item = await createSession(intent());
    let authorized = false;
    const callbacks = {
      authorize: async () => {
        authorized = true;
        return true;
      },
      apply: () => {
        throw new Error("unexpected apply");
      },
    };
    expect(
      (
        await durableExperimentalClosure({
          ...options(),
          generation: undefined as never,
          intent: item,
          ...callbacks,
        })
      ).status,
    ).toBe("unavailable");
    await prisma.$executeRaw`UPDATE experimental_generation_fence SET state = 'SEALED'`;
    expect(
      (
        await durableExperimentalClosure({
          ...options(),
          intent: item,
          ...callbacks,
        })
      ).status,
    ).toBe("unavailable");
    expect((await reconcileExperimentalClosures(options())).status).toBe(
      "unavailable",
    );
    expect(authorized).toBe(false);
    expect(await readdir(directory)).toEqual(["identity.json"]);
    expect(await revocation(item)).toEqual([{ revoked_at: null }]);
  });
  it("reconciles a commit and deduplicates a late retry with exact content", async () => {
    const item = await createSession(intent());
    expect((await execute(item)).status).toBe("committed");
    await prisma.$executeRaw`UPDATE auth_sessions SET expires_at = clock_timestamp() WHERE id = ${item.sessionId}::uuid`;
    expect((await reconcileExperimentalClosures(options())).status).toBe(
      "clear",
    );
    expect(
      (
        await execute(item, {
          authorize: async () => {
            throw new Error("must not run");
          },
        })
      ).status,
    ).toBe("committed");
    expect((await execute({ ...item, sessionId: randomUUID() })).status).toBe(
      "conflict",
    );
    expect(await revocation(item)).toEqual([
      { revoked_at: new Date(item.occurredAt) },
    ]);
    expect(
      await prisma.$queryRaw`SELECT owner_id, session_id FROM session_security_audit`,
    ).toEqual([{ owner_id: ownerId, session_id: item.sessionId }]);
  });
  it("keeps a published intent pending when apply requests no revocation", async () => {
    const item = await createSession(intent());
    expect((await execute(item, { apply: () => {} })).status).toBe(
      "indeterminate",
    );
    expect(await revocation(item)).toEqual([{ revoked_at: null }]);
    expect(
      await prisma.$queryRaw`SELECT id FROM session_security_audit`,
    ).toEqual([]);
    expect(await prisma.$queryRaw`SELECT id FROM closure_operation`).toEqual(
      [],
    );
    expect((await reconcileExperimentalClosures(options())).status).toBe(
      "pending",
    );
    expect((await execute(item)).status).toBe("committed");
    expect((await reconcileExperimentalClosures(options())).status).toBe(
      "clear",
    );
  });
  it("binds the apply capability and its audit to the authorized session and database owner", async () => {
    const item = await createSession(intent());
    const otherOwner = randomUUID();
    const other = await createSession(intent(), otherOwner);
    const declined = await execute(item, {
      authorize: async (_tx, _intent, verifiedOwner) =>
        verifiedOwner === otherOwner,
    });
    expect(declined.status).toBe("declined");
    expect((await reconcileExperimentalClosures(options())).status).toBe(
      "clear",
    );
    expect(
      (
        await execute(item, {
          apply: (revokeTarget) => {
            // Untyped arguments cannot redirect the capability or supply an audit owner.
            Reflect.apply(revokeTarget, undefined, [
              other.sessionId,
              otherOwner,
            ]);
          },
        })
      ).status,
    ).toBe("committed");
    expect(await revocation(item)).toEqual([
      { revoked_at: new Date(item.occurredAt) },
    ]);
    expect(await revocation(other)).toEqual([{ revoked_at: null }]);
    expect(
      await prisma.$queryRaw`SELECT owner_id, session_id FROM session_security_audit`,
    ).toEqual([{ owner_id: ownerId, session_id: item.sessionId }]);
  });
  it("leaves a committed intent pending when the audit owner or session state no longer matches", async () => {
    const item = await createSession(intent());
    expect((await execute(item)).status).toBe("committed");
    await prisma.$executeRaw`UPDATE session_security_audit SET owner_id = ${randomUUID()}::uuid`;
    expect((await execute(item)).status).toBe("conflict");
    expect((await reconcileExperimentalClosures(options())).status).toBe(
      "conflict",
    );
    await prisma.$executeRaw`UPDATE session_security_audit SET owner_id = ${ownerId}::uuid`;
    await prisma.$executeRaw`UPDATE auth_sessions SET revoked_at = NULL WHERE id = ${item.sessionId}::uuid`;
    expect((await reconcileExperimentalClosures(options())).status).toBe(
      "conflict",
    );
    expect(await readdir(directory)).toContain(`${item.id}.json`);
  });
  it("does not treat a prior revocation at the same instant as this operation", async () => {
    const item = await createSession(intent());
    await prisma.$executeRaw`UPDATE auth_sessions SET revoked_at = ${new Date(item.occurredAt)} WHERE id = ${item.sessionId}::uuid`;
    expect((await execute(item)).status).toBe("declined");
    expect(await prisma.$queryRaw`SELECT id FROM closure_operation`).toEqual(
      [],
    );
    expect((await reconcileExperimentalClosures(options())).status).toBe(
      "clear",
    );
  });
  it("declines a session that expires while waiting for its row lock", async () => {
    const item = await createSession(intent());
    let attempt: ReturnType<typeof execute> | undefined;
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM auth_sessions WHERE id = ${item.sessionId}::uuid FOR UPDATE`;
      const [blocker] = await tx.$queryRaw<Array<{ pid: number }>>`
        SELECT pg_backend_pid() AS pid
      `;
      if (!blocker) throw new Error("No lock holder");
      attempt = execute(item);
      const waiters = () => prisma.$queryRaw<Array<{ query_start: Date }>>`
        SELECT query_start FROM pg_stat_activity
        WHERE ${blocker.pid}::int = ANY(pg_blocking_pids(pid))
      `;
      await expect.poll(async () => (await waiters()).length).toBe(1);
      const [waiter] = await waiters();
      if (!waiter) throw new Error("No closure waiting for the session lock");
      // The session was active when the locking statement began. Give it a deadline
      // later than that statement, then let the deadline pass before releasing the lock.
      const deadline = new Date(waiter.query_start.getTime() + 1);
      await tx.$executeRaw`UPDATE auth_sessions SET expires_at = ${deadline} WHERE id = ${item.sessionId}::uuid`;
      await tx.$executeRaw`SELECT pg_sleep_until(${deadline})`;
    });
    expect((await attempt)?.status).toBe("declined");
    expect(await revocation(item)).toEqual([{ revoked_at: null }]);
    expect(
      await prisma.$queryRaw`SELECT id FROM session_security_audit`,
    ).toEqual([]);
    expect(await prisma.$queryRaw`SELECT id FROM closure_operation`).toEqual(
      [],
    );
    expect((await reconcileExperimentalClosures(options())).status).toBe(
      "clear",
    );
  });
  it("lets a transaction holding the actor lock acquire the target before authorization proceeds", async () => {
    const item = await createSession(intent());
    const actor = await createSession(intent());
    let acquired!: (pid: number) => void;
    let release!: () => void;
    const locked = new Promise<number>((resolve) => {
      acquired = resolve;
    });
    const continueBlocker = new Promise<void>((resolve) => {
      release = resolve;
    });
    const blocker = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM auth_sessions WHERE id = ${actor.sessionId}::uuid FOR UPDATE`;
      const [row] = await tx.$queryRaw<
        Array<{ pid: number }>
      >`SELECT pg_backend_pid() AS pid`;
      if (!row) throw new Error("No lock holder");
      acquired(row.pid);
      await continueBlocker;
      await tx.$executeRaw`SET LOCAL lock_timeout = '1s'`;
      await tx.$queryRaw`SELECT id FROM auth_sessions WHERE id = ${item.sessionId}::uuid FOR UPDATE`;
    });
    const pid = await locked;
    const attempt = execute(item, {
      authorize: async (tx) => {
        await tx.$queryRaw`SELECT id FROM auth_sessions WHERE id = ${actor.sessionId}::uuid FOR UPDATE`;
        return true;
      },
    });
    try {
      await expect
        .poll(async () => {
          const rows = await prisma.$queryRaw<Array<{ pid: number }>>`
          SELECT pid FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`;
          return rows.length;
        })
        .toBe(1);
    } finally {
      release();
    }
    await blocker;
    expect((await attempt).status).toBe("committed");
    expect((await reconcileExperimentalClosures(options())).status).toBe(
      "clear",
    );
  });
  it("declines if the hinted target owner changes before the target lock", async () => {
    const item = await createSession(intent());
    const newOwner = randomUUID();
    expect(
      (
        await execute(item, {
          authorize: async () => {
            await prisma.$executeRaw`UPDATE auth_sessions SET user_id = ${newOwner}::uuid WHERE id = ${item.sessionId}::uuid`;
            return true;
          },
        })
      ).status,
    ).toBe("declined");
    expect(await revocation(item)).toEqual([{ revoked_at: null }]);
    expect((await reconcileExperimentalClosures(options())).status).toBe(
      "clear",
    );
  });
  it.each([false, true])(
    "declines a session with pending containment (prior durable intent: %s)",
    async (alreadyPublished) => {
      const item = await createSession(intent());
      if (alreadyPublished) {
        expect((await execute(item, { apply: () => {} })).status).toBe(
          "indeterminate",
        );
      }
      await prisma.$executeRaw`UPDATE auth_sessions SET containment_action = 'REMOTE_REVOKE' WHERE id = ${item.sessionId}::uuid`;

      expect((await execute(item)).status).toBe("declined");
      expect(
        await prisma.$queryRaw`SELECT revoked_at, containment_action FROM auth_sessions WHERE id = ${item.sessionId}::uuid`,
      ).toEqual([{ revoked_at: null, containment_action: "REMOTE_REVOKE" }]);
      expect(
        await prisma.$queryRaw`SELECT id FROM session_security_audit`,
      ).toEqual([]);
      expect(await prisma.$queryRaw`SELECT id FROM closure_operation`).toEqual(
        [],
      );
      expect((await reconcileExperimentalClosures(options())).status).toBe(
        alreadyPublished ? "pending" : "clear",
      );
      if (alreadyPublished) {
        expect(
          JSON.parse(
            await readFile(join(directory, `${item.id}.json`), "utf8"),
          ),
        ).toEqual({ version: 1, ...item });
      }
    },
  );
  it("retains rollback and retries the same authorized content", async () => {
    const item = await createSession(intent());
    expect(
      (
        await execute(item, {
          apply: async () => {
            throw new Error("rollback");
          },
        })
      ).status,
    ).toBe("indeterminate");
    expect((await reconcileExperimentalClosures(options())).status).toBe(
      "pending",
    );
    expect((await execute({ ...item, sessionId: randomUUID() })).status).toBe(
      "conflict",
    );
    expect((await execute(item)).status).toBe("committed");
    expect((await reconcileExperimentalClosures(options())).status).toBe(
      "clear",
    );
  });
  it("reconciles a lost commit response and refuses a damaged audit", async () => {
    const item = await createSession(intent());
    const uncertain = new Proxy(prisma, {
      get(target, key, receiver) {
        if (key !== "$transaction") return Reflect.get(target, key, receiver);
        return async (...args: unknown[]) => {
          await Reflect.apply(target.$transaction, target, args);
          throw new Error("lost response");
        };
      },
    });
    expect((await execute(item, { prisma: uncertain })).status).toBe(
      "indeterminate",
    );
    expect(
      JSON.parse(await readFile(join(directory, `${item.id}.json`), "utf8")).id,
    ).toBe(item.id);
    await prisma.$executeRaw`UPDATE session_security_audit SET action = 'REMOTE_REVOKE'`;
    expect((await reconcileExperimentalClosures(options())).status).toBe(
      "conflict",
    );
    await prisma.$executeRaw`UPDATE session_security_audit SET action = 'LOGOUT'`;
    expect((await reconcileExperimentalClosures(options())).status).toBe(
      "clear",
    );
    expect((await execute(item)).status).toBe("committed");
  });
  it("serializes concurrent attempts and applies one effect", async () => {
    const item = await createSession(intent());
    const results = await Promise.all([
      execute(item),
      execute(item),
      execute(item),
    ]);
    expect(results.map((r) => r.status)).toEqual([
      "committed",
      "committed",
      "committed",
    ]);
    expect(await revocation(item)).toEqual([
      { revoked_at: new Date(item.occurredAt) },
    ]);
    expect(
      await prisma.$queryRaw`SELECT id FROM session_security_audit`,
    ).toHaveLength(1);
  });

  it("deduplicates concurrent independent processes", async () => {
    const item = await createSession(intent());
    const temp = await mkdtemp(join(tmpdir(), "closure-workers-"));
    try {
      await writeFile(join(temp, "package.json"), '{"type":"module"}');
      await symlink(
        join(process.cwd(), "apps/backend/node_modules"),
        join(temp, "node_modules"),
        "dir",
      );
      for (const name of [
        "closure-intent-journal",
        "durable-experimental-closure",
        "experimental-generation-fence",
      ]) {
        const source = await readFile(
          join(process.cwd(), `apps/backend/src/${name}.ts`),
          "utf8",
        );
        await writeFile(
          join(temp, `${name}.js`),
          ts.transpileModule(source, {
            compilerOptions: {
              module: ts.ModuleKind.ESNext,
              target: ts.ScriptTarget.ES2022,
            },
          }).outputText,
        );
      }
      await writeFile(
        join(temp, "worker.mjs"),
        `
        import { PrismaClient } from '@prisma/client';
        import { PrismaPg } from '@prisma/adapter-pg';
        import { durableExperimentalClosure } from './durable-experimental-closure.js';
        const data = JSON.parse(process.env.CLOSURE_TEST_DATA);
        const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, options: data.pgOptions }) });
        const result = await durableExperimentalClosure({ ...data, prisma, authorize: async () => true,
          apply: revokeTarget => revokeTarget() });
        await prisma.$disconnect();
        if (result.status !== 'committed') throw new Error(result.status);
      `,
      );
      const data = JSON.stringify({
        ...options(),
        prisma: undefined,
        intent: item,
        pgOptions,
      });
      const run = promisify(execFile);
      await Promise.all(
        Array.from({ length: 3 }, () =>
          run(process.execPath, [join(temp, "worker.mjs")], {
            env: { ...process.env, CLOSURE_TEST_DATA: data },
          }),
        ),
      );
      expect(await revocation(item)).toEqual([
        { revoked_at: new Date(item.occurredAt) },
      ]);
      expect(
        await prisma.$queryRaw`SELECT id FROM session_security_audit`,
      ).toHaveLength(1);
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  });
});
