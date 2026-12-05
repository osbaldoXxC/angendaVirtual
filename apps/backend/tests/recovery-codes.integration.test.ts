import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  consumeRecoveryCode,
  replaceRecoveryCodeSet,
} from "../src/recovery-code-store.js";
import { digestRecoveryCode } from "../src/recovery-codes.js";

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
  adapter: new PrismaPg({ connectionString: url }),
});
const observer = new Client({ connectionString: url });
const userId = randomUUID();

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function waitUntilBlocked(pid: number) {
  const deadline = Date.now() + 15_000;
  let lastState = "not visible";
  while (Date.now() < deadline) {
    const { rows } = await observer.query<{
      state: string | null;
      wait_event_type: string | null;
      wait_event: string | null;
      blocking_pids: number[];
      query: string;
    }>(
      `
      SELECT state, wait_event_type, wait_event,
             pg_blocking_pids(pid) AS blocking_pids, left(query, 160) AS query
      FROM pg_stat_activity WHERE pid = $1
    `,
      [pid],
    );
    const state = rows[0];
    lastState = `${state?.state ?? "missing"}/${state?.wait_event_type ?? "none"}/${state?.wait_event ?? "none"}; blockers=${state?.blocking_pids.join(",") ?? "none"}; query=${state?.query ?? "missing"}`;
    if (state?.blocking_pids.length) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(
    `Synthetic transaction did not reach a row lock: ${lastState}`,
  );
}

beforeAll(async () => {
  await observer.connect();
  await prisma.user.create({ data: { id: userId } });
});
beforeEach(async () => prisma.recoveryCode.deleteMany({ where: { userId } }));
afterAll(async () => {
  await prisma.recoveryCode.deleteMany({ where: { userId } });
  await prisma.user.delete({ where: { id: userId } });
  await observer.end();
  await prisma.$disconnect();
});

describe("PostgreSQL recovery codes", () => {
  it("rejects invalid accounts and codes without authorizing another account", async () => {
    const now = new Date();
    await expect(
      prisma.$transaction((tx) => replaceRecoveryCodeSet(tx, "invalid", now)),
    ).resolves.toBeNull();
    await expect(
      prisma.$transaction((tx) =>
        replaceRecoveryCodeSet(tx, randomUUID(), now),
      ),
    ).resolves.toBeNull();
    const codes = await prisma.$transaction((tx) =>
      replaceRecoveryCodeSet(tx, userId, now),
    );
    await expect(
      prisma.$transaction((tx) =>
        consumeRecoveryCode(tx, randomUUID(), codes![0], now),
      ),
    ).resolves.toBe(false);
  });

  it("rolls back revocation when replacement fails", async () => {
    const now = new Date();
    const codes = await prisma.$transaction((tx) =>
      replaceRecoveryCodeSet(tx, userId, now),
    );
    await expect(
      prisma.$transaction(async (tx) => {
        await replaceRecoveryCodeSet(tx, userId, new Date(now.getTime() + 1));
        throw new Error("synthetic rollback");
      }),
    ).rejects.toThrow("synthetic rollback");
    const verifier = await prisma.recoveryCode.findUnique({
      where: { digest: digestRecoveryCode(codes![0]!) },
    });
    expect(verifier?.revokedAt).toBeNull();
    expect(
      await prisma.recoveryCode.count({ where: { userId, revokedAt: null } }),
    ).toBe(10);
  });

  it("stores only digests, rotates all codes atomically and consumes once", async () => {
    const now = new Date();
    const firstSet = await prisma.$transaction((tx) =>
      replaceRecoveryCodeSet(tx, userId, now),
    );
    expect(firstSet).toHaveLength(10);
    const saved = await prisma.recoveryCode.findMany({ where: { userId } });
    expect(saved.map(({ digest }) => digest)).toContain(
      digestRecoveryCode(firstSet![0]!),
    );
    expect(saved.some(({ digest }) => firstSet!.includes(digest))).toBe(false);

    const secondSet = await prisma.$transaction((tx) =>
      replaceRecoveryCodeSet(tx, userId, new Date(now.getTime() + 1)),
    );
    expect(secondSet).toHaveLength(10);
    expect(await prisma.recoveryCode.count({ where: { userId } })).toBe(20);
    expect(
      await prisma.recoveryCode.count({ where: { userId, revokedAt: null } }),
    ).toBe(10);
    expect(
      await prisma.$transaction((tx) =>
        consumeRecoveryCode(tx, userId, firstSet![1], now),
      ),
    ).toBe(false);

    const attempts = await Promise.all([
      prisma.$transaction((tx) =>
        consumeRecoveryCode(tx, userId, secondSet![0], now),
      ),
      prisma.$transaction((tx) =>
        consumeRecoveryCode(tx, userId, secondSet![0], now),
      ),
    ]);
    expect(attempts.sort()).toEqual([false, true]);
    expect(
      await prisma.$transaction((tx) =>
        consumeRecoveryCode(tx, userId, "!", now),
      ),
    ).toBe(false);
  });

  it("serializes a successful consumption before recovery-code replacement", async () => {
    const now = new Date();
    const previous = await prisma.$transaction((tx) =>
      replaceRecoveryCodeSet(tx, userId, now),
    );
    const locked = deferred<number>();
    const releaseConsumer = deferred<void>();
    const consumer = prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`
        SELECT id FROM recovery_codes
        WHERE digest = ${digestRecoveryCode(previous![0]!)} FOR UPDATE
      `;
        const [row] = await tx.$queryRaw<Array<{ pid: number }>>`
        SELECT pg_backend_pid() AS pid
      `;
        locked.resolve(Number(row!.pid));
        await releaseConsumer.promise;
        return consumeRecoveryCode(tx, userId, previous![0], now);
      },
      { timeout: 20000 },
    );
    await locked.promise;
    let releaseRotation!: () => void;
    const rotationGate = new Promise<void>((resolve) => {
      releaseRotation = resolve;
    });
    const rotatingPid = deferred<number>();
    const rotation = prisma.$transaction(
      async (tx) => {
        const [row] = await tx.$queryRaw<Array<{ pid: number }>>`
        SELECT pg_backend_pid() AS pid
      `;
        rotatingPid.resolve(Number(row!.pid));
        const next = await replaceRecoveryCodeSet(
          tx,
          userId,
          new Date(now.getTime() + 1),
        );
        await rotationGate;
        return next;
      },
      { timeout: 25000 },
    );

    try {
      await waitUntilBlocked(await rotatingPid.promise);
    } finally {
      releaseConsumer.resolve();
      releaseRotation();
    }
    const [consumed, replacement] = await Promise.all([consumer, rotation]);
    expect(consumed).toBe(true);
    expect(replacement).toHaveLength(10);
    expect(
      await prisma.recoveryCode.count({ where: { userId, revokedAt: null } }),
    ).toBe(10);
    expect(
      await prisma.recoveryCode.count({
        where: {
          userId,
          digest: { in: previous!.map(digestRecoveryCode) },
          revokedAt: null,
        },
      }),
    ).toBe(0);
  }, 30000);

  it("rejects an old-code consumption that waits behind replacement", async () => {
    const now = new Date();
    const previous = await prisma.$transaction((tx) =>
      replaceRecoveryCodeSet(tx, userId, now),
    );
    const releaseRotation = deferred<void>();
    const releaseConsumer = deferred<void>();
    const rotation = prisma.$transaction(
      async (tx) => {
        const replacement = await replaceRecoveryCodeSet(
          tx,
          userId,
          new Date(now.getTime() + 1),
        );
        releaseRotation.resolve();
        await releaseConsumer.promise;
        return replacement;
      },
      { timeout: 25000 },
    );
    const consumerPid = deferred<number>();
    let consumer: Promise<boolean> | undefined;

    let barrierError: unknown;
    try {
      await Promise.race([
        releaseRotation.promise,
        rotation.then(() => {
          throw new Error(
            "Replacement transaction ended before releasing its lock",
          );
        }),
      ]);
      consumer = prisma.$transaction(
        async (tx) => {
          const [row] = await tx.$queryRaw<Array<{ pid: number }>>`
          SELECT pg_backend_pid() AS pid
        `;
          consumerPid.resolve(Number(row!.pid));
          await tx.$queryRaw`
            SELECT id FROM recovery_codes
            WHERE digest = ${digestRecoveryCode(previous![0]!)} FOR UPDATE
          `;
          return consumeRecoveryCode(tx, userId, previous![0], now);
        },
        { timeout: 25000 },
      );
      await waitUntilBlocked(await consumerPid.promise);
    } catch (error) {
      barrierError = error;
    } finally {
      releaseConsumer.resolve();
    }
    const outcomes = await Promise.allSettled(
      consumer === undefined ? [rotation] : [rotation, consumer],
    );
    if (barrierError !== undefined) {
      const details = outcomes.map((outcome) =>
        outcome.status === "fulfilled"
          ? `fulfilled:${JSON.stringify(outcome.value)}`
          : `rejected:${String(outcome.reason)}`,
      );
      throw new Error(
        `${String(barrierError)}; transactions=${details.join(" | ")}`,
      );
    }
    if (consumer === undefined) {
      throw new Error("Consumer transaction was not started");
    }
    const [replacement, consumed] = await Promise.all([rotation, consumer]);
    expect(consumed).toBe(false);
    expect(replacement).toHaveLength(10);
    expect(
      await prisma.recoveryCode.count({ where: { userId, revokedAt: null } }),
    ).toBe(10);
    expect(
      await prisma.recoveryCode.count({
        where: {
          userId,
          digest: { in: previous!.map(digestRecoveryCode) },
          revokedAt: null,
        },
      }),
    ).toBe(0);
  }, 30000);
});
