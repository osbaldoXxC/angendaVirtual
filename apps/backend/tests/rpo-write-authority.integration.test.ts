import { randomBytes } from "node:crypto";
import { setTimeout } from "node:timers/promises";

import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  holdRpoWriteAuthority,
  revokeRpoWriteAuthority,
} from "../src/rpo-write-authority.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1") {
  throw new Error("Synthetic database consent and DATABASE_URL are required");
}
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test") {
  throw new Error("RPO tests require the isolated local agenda_test database");
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url, max: 3 }),
});
const fixtureSchema = "rpo_fixture_" + randomBytes(8).toString("hex");
const schemaIdentifier = Prisma.raw(fixtureSchema);
const lockTimeoutMs = 8_000;

beforeAll(async () => {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`CREATE SCHEMA ${schemaIdentifier}`;
    await tx.$executeRaw`
      CREATE TABLE ${schemaIdentifier}.rpo_write_authority
      (LIKE public.rpo_write_authority INCLUDING ALL)
    `;
    await tx.$executeRaw`
      INSERT INTO ${schemaIdentifier}.rpo_write_authority (singleton)
      VALUES (TRUE)
    `;
  });
});

afterAll(async () => {
  try {
    await prisma.$executeRaw`DROP TABLE IF EXISTS ${schemaIdentifier}.rpo_write_authority`;
    await prisma.$executeRaw`DROP SCHEMA IF EXISTS ${schemaIdentifier}`;
  } finally {
    await prisma.$disconnect();
  }
});

async function fixtureConnection(tx: Prisma.TransactionClient) {
  await tx.$queryRaw`
    SELECT set_config('search_path', ${fixtureSchema}, TRUE),
           set_config('lock_timeout', ${String(lockTimeoutMs)}, TRUE)
  `;
  const [backend] = await tx.$queryRaw<Array<{ pid: number }>>`
    SELECT pg_backend_pid() AS pid
  `;
  if (!backend) throw new Error("Missing PostgreSQL backend");
  return backend.pid;
}

async function waitForBlock(waiter: number, holder: number) {
  const deadline = performance.now() + 3_000;
  while (performance.now() < deadline) {
    const [state] = await prisma.$queryRaw<Array<{ blocked: boolean }>>`
      SELECT ${holder}::int = ANY(pg_blocking_pids(${waiter}::int)) AS blocked
    `;
    if (state?.blocked) return;
    await setTimeout(10);
  }
  throw new Error("Expected PostgreSQL row-lock wait did not occur");
}

async function currentGeneration(tx: Prisma.TransactionClient) {
  const [row] = await tx.$queryRaw<Array<{ generation: bigint }>>`
    SELECT generation FROM ${schemaIdentifier}.rpo_write_authority
    WHERE singleton = TRUE
  `;
  if (!row) throw new Error("Missing isolated authority row");
  return row.generation;
}

describe("RPO authority serialization in PostgreSQL", () => {
  it.each([false, true])(
    "orders guard and revoke without admitting writes (revoker first: %s)",
    async (revokerFirst) => {
      const before = await currentGeneration(prisma);
      const firstPid = Promise.withResolvers<number>();
      const secondPid = Promise.withResolvers<number>();
      const release = Promise.withResolvers<void>();
      const options = { timeout: lockTimeoutMs, maxWait: 3_000 };

      const first = prisma.$transaction(async (tx) => {
        const pid = await fixtureConnection(tx);
        if (revokerFirst) await revokeRpoWriteAuthority(tx);
        else expect(await holdRpoWriteAuthority(tx)).toBe(false);
        firstPid.resolve(pid);
        await release.promise;
      }, options);
      void first.catch(firstPid.reject);

      const second = prisma.$transaction(async (tx) => {
        await firstPid.promise;
        secondPid.resolve(await fixtureConnection(tx));
        if (revokerFirst) expect(await holdRpoWriteAuthority(tx)).toBe(false);
        else await revokeRpoWriteAuthority(tx);
        return currentGeneration(tx);
      }, options);
      void second.catch(secondPid.reject);

      try {
        await waitForBlock(await secondPid.promise, await firstPid.promise);
        expect(await currentGeneration(prisma)).toBe(before);
        release.resolve();
        await first;
        expect(await second).toBe(before + 1n);
        expect(await currentGeneration(prisma)).toBe(before + 1n);
      } finally {
        release.resolve();
        await Promise.allSettled([first, second]);
      }
    },
    12_000,
  );
});
