import type { PrismaClient } from "@prisma/client";
import { afterEach, expect, it, vi } from "vitest";
import { createAriLabSnapshots } from "../src/ari-learning-snapshot.js";

afterEach(() => {
  vi.unstubAllEnvs();
});
it("rejects non-synthetic configuration before connecting", async () => {
  vi.stubEnv("AGENDA_ALLOW_SYNTHETIC_DB", "0");
  const db = { $transaction: vi.fn() } as unknown as PrismaClient;
  await expect(createAriLabSnapshots(db).capture()).rejects.toThrow(
    "Synthetic laboratory database required",
  );
  expect(db.$transaction).not.toHaveBeenCalled();
});
it("exposes only aggregate counts, detects revocation and expires", async () => {
  vi.stubEnv("AGENDA_ALLOW_SYNTHETIC_DB", "1");
  vi.stubEnv("AGENDA_TEST_PREPARED", "1");
  vi.stubEnv("AGENDA_SYNTHETIC_CLUSTER_ID", "12345");
  vi.stubEnv(
    "DATABASE_URL",
    "postgresql://agenda_test:test@127.0.0.1:5432/agenda_test",
  );
  let enabled = true,
    now = 1000;
  const tx = {
    $queryRaw: async (strings: TemplateStringsArray) => {
      const sql = strings.join("?");
      if (sql.includes("current_database"))
        return [{ db: "agenda_test", role: "agenda_test", id: "12345" }];
      if (sql.includes("FROM ari_learning_preferences ORDER"))
        return [
          {
            account_id: "private-account",
            generation: "private-generation",
            enabled,
            rebuild_required: false,
          },
        ];
      return enabled
        ? [
            {
              account_id: "private-account",
              hour: 10,
              period: "am",
              count: 3,
              last_id: "3",
            },
          ]
        : [];
    },
  };
  const db = {
    $transaction: async (fn: (arg: typeof tx) => unknown) => fn(tx),
  } as unknown as PrismaClient;
  const labKey = new Uint8Array(32).fill(7);
  const snapshots = createAriLabSnapshots(db, () => now, labKey);
  const snapshot = await snapshots.capture();
  expect(snapshot.categories).toEqual({
    morning: 3,
    afternoon: 0,
    evening: 0,
    in_person: 0,
    virtual: 0,
    phone: 0,
    unclear: 0,
  });
  expect(JSON.stringify(snapshot)).not.toContain("private-");
  expect(snapshot.version).toMatch(/^[a-f0-9]{64}$/);
  expect(await snapshots.isCurrent(snapshot)).toBe(true);
  now += 1;
  const second = await createAriLabSnapshots(db, () => now, labKey).capture();
  expect(second.version).toBe(snapshot.version);
  expect(second.proof).not.toBe(snapshot.proof);
  expect(
    await snapshots.isCurrent({
      ...snapshot,
      expiresAt: snapshot.expiresAt + 1000,
    }),
  ).toBe(false);
  expect(
    await snapshots.isCurrent({
      ...snapshot,
      categories: { ...snapshot.categories, morning: 999 },
    }),
  ).toBe(false);
  enabled = false;
  expect(await snapshots.isCurrent(snapshot)).toBe(false);
  enabled = true;
  now = snapshot.expiresAt;
  expect(await snapshots.isCurrent(snapshot)).toBe(false);
});
