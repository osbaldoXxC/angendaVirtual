import { randomUUID } from "node:crypto";
import {
  chmod,
  mkdtemp,
  readFile,
  readdir,
  rm,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { experimentalClosureTransaction } from "../src/experimental-closure-transaction.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1")
  throw new Error("Synthetic database required");
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test")
  throw new Error("Isolated database required");
const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: url,
    options: "-c search_path=closure_transaction_integration",
  }),
});
let directory = "";
let schemaCreated = false;
const storeId = randomUUID();
const dbEpoch = randomUUID();
const generation = randomUUID();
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

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "closure-pg-"));
  await chmod(directory, 0o700);
  await writeFile(
    join(directory, "identity.json"),
    JSON.stringify({ version: 1, storeId, dbEpoch }),
    { mode: 0o600 },
  );
  await prisma.$executeRaw`CREATE SCHEMA closure_transaction_integration`;
  schemaCreated = true;
  await prisma.$executeRaw`CREATE TABLE experimental_generation_fence (singleton boolean PRIMARY KEY, store_id uuid NOT NULL, db_epoch uuid NOT NULL, generation uuid NOT NULL, state text NOT NULL)`;
  await prisma.$executeRaw`INSERT INTO experimental_generation_fence VALUES (true, ${storeId}::uuid, ${dbEpoch}::uuid, ${generation}::uuid, 'ACTIVE')`;
  await prisma.$executeRaw`CREATE TABLE closure_experimental_test (id uuid PRIMARY KEY)`;
});
afterAll(async () => {
  if (schemaCreated) {
    await prisma.$executeRaw`DROP TABLE IF EXISTS closure_experimental_test, experimental_generation_fence`;
    await prisma.$executeRaw`DROP SCHEMA closure_transaction_integration`;
  }
  await prisma.$disconnect();
  if (directory) await rm(directory, { recursive: true, force: true });
});

describe("experimental closure transaction", () => {
  it("rejects missing and sealed generations before authorization or publication", async () => {
    let called = false;
    const callbacks = {
      authorize: async () => {
        called = true;
        return intent();
      },
      apply: async () => {
        throw new Error("unexpected apply");
      },
    };
    expect(
      (
        await experimentalClosureTransaction({
          ...options(),
          generation: undefined as never,
          ...callbacks,
        })
      ).status,
    ).toBe("unavailable");
    await prisma.$executeRaw`UPDATE experimental_generation_fence SET state = 'SEALED'`;
    try {
      expect(
        (await experimentalClosureTransaction({ ...options(), ...callbacks }))
          .status,
      ).toBe("unavailable");
      expect(called).toBe(false);
      expect(await readdir(directory)).toEqual(["identity.json"]);
    } finally {
      // Fixture initialization for independent legacy protocol cases.
      await prisma.$executeRaw`UPDATE experimental_generation_fence SET state = 'ACTIVE'`;
    }
  });
  it("holds the same PostgreSQL lock across authorization, publication and commit", async () => {
    const item = intent();
    let release!: () => void;
    let entered!: () => void;
    let closurePid = 0;
    const ownerHoldsLock = async () => {
      const [lock] = await prisma.$queryRaw<Array<{ held: boolean }>>`
        SELECT EXISTS (
          SELECT 1 FROM pg_locks
          WHERE locktype = 'advisory' AND granted AND pid = ${closurePid}::int
            AND classid = 1094927428 AND objid = 1129074515 AND objsubid = 2
        ) AS held`;
      return lock?.held;
    };
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    const published = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const execution = experimentalClosureTransaction({
      ...options(),
      authorize: async (tx) => {
        const [backend] = await tx.$queryRaw<
          Array<{ pid: number }>
        >`SELECT pg_backend_pid() AS pid`;
        closurePid = backend!.pid;
        expect(await ownerHoldsLock()).toBe(true);
        return item;
      },
      apply: async (tx, recorded) => {
        await tx.$executeRaw`INSERT INTO closure_experimental_test(id) VALUES (${recorded.id}::uuid)`;
        entered();
        await waiting;
      },
    });
    const readCommittedRow = () => prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM closure_experimental_test WHERE id = ${item.id}::uuid`;
    try {
      expect(
        await Promise.race([published.then(() => "published"), execution]),
      ).toBe("published");
      expect(
        JSON.parse(await readFile(join(directory, `${item.id}.json`), "utf8"))
          .id,
      ).toBe(item.id);
      expect(await ownerHoldsLock()).toBe(true);
      const [locked] = await prisma.$queryRaw<
        Array<{ acquired: boolean }>
      >`SELECT pg_try_advisory_xact_lock(1094927428, 1129074515) AS acquired`;
      expect(locked?.acquired).toBe(false);
      expect(await readCommittedRow()).toEqual([]);
    } finally {
      release();
      await execution;
    }
    expect((await execution).status).toBe("committed");
    // Other suites may already hold the key. Only the closing backend must release it.
    expect(await ownerHoldsLock()).toBe(false);
    expect(await readCommittedRow()).toEqual([{ id: item.id }]);
  });
  it("refuses another authorization while any intent is pending", async () => {
    let authorized = false;
    const result = await experimentalClosureTransaction({
      ...options(),
      authorize: async () => {
        authorized = true;
        return intent();
      },
      apply: async () => {},
    });
    expect(result.status).toBe("unavailable");
    expect(authorized).toBe(false);
  });
  it("keeps the intent after rollback and reports an indeterminate outcome", async () => {
    for (const name of await readdir(directory))
      if (name.endsWith(".json") && name !== "identity.json")
        await unlink(join(directory, name));
    const item = intent();
    const result = await experimentalClosureTransaction({
      ...options(),
      authorize: async () => item,
      apply: async (tx) => {
        await tx.$executeRaw`INSERT INTO closure_experimental_test(id) VALUES (${item.id}::uuid)`;
        throw new Error("synthetic failure");
      },
    });
    expect(result.status).toBe("indeterminate");
    expect(
      JSON.parse(await readFile(join(directory, `${item.id}.json`), "utf8")).id,
    ).toBe(item.id);
    expect(
      await prisma.$queryRaw`SELECT id FROM closure_experimental_test WHERE id = ${item.id}::uuid`,
    ).toEqual([]);
  });
  it("retains the intent if a committed response is lost", async () => {
    for (const name of await readdir(directory))
      if (name.endsWith(".json") && name !== "identity.json")
        await unlink(join(directory, name));
    const item = intent();
    const uncertain = new Proxy(prisma, {
      get(target, key, receiver) {
        if (key !== "$transaction") return Reflect.get(target, key, receiver);
        return async (...args: unknown[]) => {
          await Reflect.apply(target.$transaction, target, args);
          throw new Error("synthetic lost commit response");
        };
      },
    });
    const result = await experimentalClosureTransaction({
      ...options(),
      prisma: uncertain,
      authorize: async () => item,
      apply: async (tx) => {
        await tx.$executeRaw`INSERT INTO closure_experimental_test(id) VALUES (${item.id}::uuid)`;
      },
    });
    expect(result.status).toBe("indeterminate");
    expect(
      JSON.parse(await readFile(join(directory, `${item.id}.json`), "utf8")).id,
    ).toBe(item.id);
    expect(
      await prisma.$queryRaw`SELECT id FROM closure_experimental_test WHERE id = ${item.id}::uuid`,
    ).toHaveLength(1);
  });
});
