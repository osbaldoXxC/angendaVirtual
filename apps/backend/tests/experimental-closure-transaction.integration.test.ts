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
  adapter: new PrismaPg({ connectionString: url }),
});
let directory = "";
const storeId = randomUUID();
const dbEpoch = randomUUID();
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
});

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "closure-pg-"));
  await chmod(directory, 0o700);
  await writeFile(
    join(directory, "identity.json"),
    JSON.stringify({ version: 1, storeId, dbEpoch }),
    { mode: 0o600 },
  );
  await prisma.$executeRaw`CREATE TABLE closure_experimental_test (id uuid PRIMARY KEY)`;
});
afterAll(async () => {
  await prisma.$executeRaw`DROP TABLE IF EXISTS closure_experimental_test`;
  await prisma.$disconnect();
  if (directory) await rm(directory, { recursive: true, force: true });
});

describe("experimental closure transaction", () => {
  it("holds the same PostgreSQL lock across authorization, publication and commit", async () => {
    const item = intent();
    let release!: () => void;
    let entered!: () => void;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    const published = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const execution = experimentalClosureTransaction({
      ...options(),
      authorize: async () => {
        const [lock] = await prisma.$queryRaw<
          Array<{ acquired: boolean }>
        >`SELECT pg_try_advisory_xact_lock(1094927428, 1129074515) AS acquired`;
        expect(lock?.acquired).toBe(false);
        return item;
      },
      apply: async (tx, recorded) => {
        await tx.$executeRaw`INSERT INTO closure_experimental_test(id) VALUES (${recorded.id}::uuid)`;
        entered();
        await waiting;
      },
    });
    await published;
    try {
      expect(
        JSON.parse(await readFile(join(directory, `${item.id}.json`), "utf8"))
          .id,
      ).toBe(item.id);
      const [locked] = await prisma.$queryRaw<
        Array<{ acquired: boolean }>
      >`SELECT pg_try_advisory_xact_lock(1094927428, 1129074515) AS acquired`;
      expect(locked?.acquired).toBe(false);
    } finally {
      release();
    }
    expect((await execution).status).toBe("committed");
    const [unlocked] = await prisma.$queryRaw<
      Array<{ acquired: boolean }>
    >`SELECT pg_try_advisory_xact_lock(1094927428, 1129074515) AS acquired`;
    expect(unlocked?.acquired).toBe(true);
    const rows = await prisma.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM closure_experimental_test WHERE id = ${item.id}::uuid`;
    expect(rows).toHaveLength(1);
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
