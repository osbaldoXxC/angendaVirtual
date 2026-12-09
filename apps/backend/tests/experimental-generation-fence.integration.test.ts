import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  activateExperimentalGeneration,
  sealExperimentalGeneration,
  withExperimentalGeneration,
} from "../src/experimental-generation-fence.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1")
  throw new Error("Synthetic database required");
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test")
  throw new Error("Isolated database required");
const schema = "generation_fence_integration";
const createClient = () =>
  new PrismaClient({
    adapter: new PrismaPg({
      connectionString: url,
      options: `-c search_path=${schema}`,
    }),
  });
const prisma = createClient();
let created = false;
let identity = {
  storeId: randomUUID(),
  dbEpoch: randomUUID(),
  generation: randomUUID(),
};

beforeAll(async () => {
  await prisma.$executeRawUnsafe(`CREATE SCHEMA ${schema}`);
  created = true;
  await prisma.$executeRawUnsafe(
    readFileSync(
      "apps/backend/prisma/migrations/20261208001500_experimental_generation_fence/migration.sql",
      "utf8",
    ),
  );
  await prisma.$executeRaw`CREATE TABLE protected_writes (value text NOT NULL)`;
});
beforeEach(async () => {
  identity = {
    storeId: randomUUID(),
    dbEpoch: randomUUID(),
    generation: randomUUID(),
  };
  await prisma.$executeRaw`DELETE FROM experimental_generation_fence`;
  await prisma.$executeRaw`DELETE FROM protected_writes`;
  await prisma.$executeRaw`INSERT INTO experimental_generation_fence VALUES (true, ${identity.storeId}::uuid, ${identity.dbEpoch}::uuid, ${identity.generation}::uuid, 'ACTIVE')`;
});
afterAll(async () => {
  if (created) await prisma.$executeRawUnsafe(`DROP SCHEMA ${schema} CASCADE`);
  await prisma.$disconnect();
});

// A distinct Node process models a writer dying while holding a transaction.
function startWriter() {
  const script = `const {Client}=require('pg'); (async()=>{const c=new Client({connectionString:process.env.DATABASE_URL,options:'-c search_path=generation_fence_integration'});await c.connect();await c.query('BEGIN');await c.query('SELECT * FROM experimental_generation_fence WHERE singleton = true FOR SHARE');await c.query("INSERT INTO protected_writes VALUES ('child')");console.log('locked');process.stdin.resume();})().catch(e=>{console.error(e);process.exit(1)});`;
  return spawn(process.execPath, ["-e", script], {
    cwd: "apps/backend",
    env: process.env,
    stdio: ["pipe", "pipe", "pipe"],
  });
}

describe("experimental PostgreSQL generation fence", () => {
  it("waits for a separate crashed writer, rolls it back, and fences the old generation", async () => {
    const child = startWriter();
    try {
      const [data] = await once(child.stdout, "data");
      expect(String(data)).toContain("locked");
      let settled = false;
      const sealing = sealExperimentalGeneration({ prisma, identity }).finally(
        () => {
          settled = true;
        },
      );
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(settled).toBe(false);
      child.kill("SIGKILL");
      await once(child, "exit");
      const sealed = await sealing;
      expect(sealed.status).toBe("ok");
      if (sealed.status !== "ok") throw new Error("seal failed");
      expect(await prisma.$queryRaw`SELECT * FROM protected_writes`).toEqual(
        [],
      );
      expect(
        (
          await withExperimentalGeneration({
            prisma,
            identity,
            work: async () => {
              throw new Error("old generation ran");
            },
          })
        ).status,
      ).toBe("unavailable");
      const restarted = createClient();
      try {
        expect(
          (
            await withExperimentalGeneration({
              prisma: restarted,
              identity: sealed.value,
              work: async () => null,
            })
          ).status,
        ).toBe("unavailable");
        expect(
          (
            await activateExperimentalGeneration({
              prisma: restarted,
              identity: sealed.value,
              reconcile: async () => true,
            })
          ).status,
        ).toBe("unavailable");
        expect(
          (
            await withExperimentalGeneration({
              prisma: restarted,
              identity: sealed.value,
              work: async (tx) => {
                await tx.$executeRaw`INSERT INTO protected_writes VALUES ('new')`;
                return true;
              },
            })
          ).status,
        ).toBe("unavailable");
      } finally {
        await restarted.$disconnect();
      }
    } finally {
      child.kill("SIGKILL");
    }
  });

  it("waits for a protected commit and lets only one recovery rotate", async () => {
    let release!: () => void;
    let admitted!: () => void;
    const entered = new Promise<void>((resolve) => {
      admitted = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const write = withExperimentalGeneration({
      prisma,
      identity,
      work: async (tx) => {
        await tx.$executeRaw`INSERT INTO protected_writes VALUES ('committed')`;
        admitted();
        await gate;
        return true;
      },
    });
    await entered;
    const first = sealExperimentalGeneration({ prisma, identity });
    const second = sealExperimentalGeneration({ prisma, identity });
    release();
    expect((await write).status).toBe("ok");
    const statuses = [(await first).status, (await second).status].sort();
    expect(statuses).toEqual(["ok", "unavailable"]);
    expect(await prisma.$queryRaw`SELECT value FROM protected_writes`).toEqual([
      { value: "committed" },
    ]);
  });

  it("does not activate after failed reconciliation or rollback protected writes", async () => {
    expect(
      (
        await withExperimentalGeneration({
          prisma,
          identity,
          work: async (tx) => {
            await tx.$executeRaw`INSERT INTO protected_writes VALUES ('rollback')`;
            throw new Error("fail");
          },
        })
      ).status,
    ).toBe("indeterminate");
    expect(await prisma.$queryRaw`SELECT * FROM protected_writes`).toEqual([]);
    const sealed = await sealExperimentalGeneration({ prisma, identity });
    if (sealed.status !== "ok") throw new Error("seal failed");
    expect(
      (
        await activateExperimentalGeneration({
          prisma,
          identity: sealed.value,
          reconcile: async () => false,
        })
      ).status,
    ).toBe("unavailable");
    expect(
      (
        await withExperimentalGeneration({
          prisma,
          identity: sealed.value,
          work: async () => true,
        })
      ).status,
    ).toBe("unavailable");
    expect(
      (await sealExperimentalGeneration({ prisma, identity })).status,
    ).toBe("unavailable");
  });
});
