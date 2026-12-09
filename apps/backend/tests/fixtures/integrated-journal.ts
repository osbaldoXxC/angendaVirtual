import { randomUUID } from "node:crypto";
import {
  chmod,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import type { ExperimentalJournalOptions } from "../../src/durable-experimental-closure.js";

const migrations = new URL("../../prisma/migrations/", import.meta.url);

export function createIntegratedJournalFixture() {
  const url = process.env.DATABASE_URL;
  if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1") {
    throw new Error("Synthetic database consent and DATABASE_URL are required");
  }
  const endpoint = new URL(url);
  if (
    !["postgres:", "postgresql:"].includes(endpoint.protocol) ||
    endpoint.hostname !== "127.0.0.1" ||
    endpoint.pathname !== "/agenda_test"
  ) {
    throw new Error(
      "Integration tests require the isolated local agenda_test database",
    );
  }

  // Pin the generated schema for both raw SQL and Prisma model operations.
  endpoint.search = "";
  const schema = `journal_test_${randomUUID().replaceAll("-", "")}`;
  function createClient(max?: number) {
    return new PrismaClient({
      adapter: new PrismaPg(
        {
          connectionString: endpoint.href,
          options: `-c search_path=${schema}`,
          max,
        },
        { schema },
      ),
    });
  }
  const adapter = new PrismaPg(
    { connectionString: endpoint.href, options: `-c search_path=${schema}` },
    { schema },
  );
  const prisma = new PrismaClient({ adapter });
  const storeId = randomUUID();
  const dbEpoch = randomUUID();
  const generation = { storeId, dbEpoch, generation: randomUUID() };
  let schemaCreated = false;
  let directory = "";

  function journal(): ExperimentalJournalOptions {
    return {
      prisma,
      directory,
      expectedStoreId: storeId,
      expectedDbEpoch: dbEpoch,
      generation,
    };
  }

  async function setup() {
    await prisma.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    schemaCreated = true;
    const migrationAdapter = await adapter.connect();
    try {
      const entries = await readdir(migrations, { withFileTypes: true });
      const names = entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort();
      for (const name of names) {
        const sql = await readFile(
          new URL(`${name}/migration.sql`, migrations),
          "utf8",
        );
        await migrationAdapter.underlyingDriver().query(sql);
      }
    } finally {
      await migrationAdapter.dispose();
    }

    directory = await mkdtemp(join(tmpdir(), "agenda-journal-test-"));
    await chmod(directory, 0o700);
    await writeFile(
      join(directory, "identity.json"),
      JSON.stringify({ version: 1, storeId, dbEpoch }),
      { mode: 0o600 },
    );
    await prisma.$executeRaw`INSERT INTO experimental_generation_fence
      (singleton, store_id, db_epoch, generation, state)
      VALUES (true, ${storeId}::uuid, ${dbEpoch}::uuid, ${generation.generation}::uuid, 'ACTIVE')`;
  }

  async function teardown() {
    try {
      if (schemaCreated) {
        await prisma.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
      }
    } finally {
      await prisma.$disconnect();
      if (directory) await rm(directory, { recursive: true, force: true });
    }
  }

  return { prisma, createClient, journal, setup, teardown };
}
