import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
import { lockLiveRegistrationReservation } from "../src/registration-reservation.js";
import { reserveRegistrationIdentity } from "../src/registration-reserve.js";
import {
  digestRegistrationCode,
  verifyRegistrationCode,
} from "../src/registration-code.js";
import { verifyAndConsumeRegistrationCode } from "../src/registration-consume.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1")
  throw new Error("Synthetic database consent required");
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test")
  throw new Error("Only isolated local agenda_test database is allowed");
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const consumer = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url, max: 1 }),
});
const identities: string[] = [];
afterAll(async () => {
  await prisma.registrationReservation.deleteMany({
    where: { localPart: { in: identities } },
  });
  await Promise.all([prisma.$disconnect(), consumer.$disconnect()]);
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
async function waitForBlock(consumerPid: number, holderPid: number) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const [state] = await prisma.$queryRaw<Array<{ blocked: boolean }>>`
      SELECT ${holderPid}::int = ANY(pg_blocking_pids(${consumerPid}::int)) AS blocked
    `;
    if (state?.blocked) return;
    await setTimeout(10);
  }
  throw new Error("Reservation consumer did not block on expected holder");
}
describe("registration reservation races", () => {
  it.each(["read", "replace", "rollback", "consume"] as const)(
    "handles %s while blocked",
    async (kind) => {
      const localPart = `Synthetic+${randomUUID()}`;
      identities.push(localPart);
      const identity = { localPart, domainAscii: "example.invalid" };
      const key = randomBytes(32);
      const createdAt = new Date();
      const expiresAt = new Date(createdAt.getTime() + 86400000);
      const data = {
        id: randomUUID(),
        ...identity,
        codeDigest: "a".repeat(64),
        createdAt,
        expiresAt,
        codeExpiresAt: expiresAt,
      };
      data.codeDigest = digestRegistrationCode(data.id, "ABCDEFGH", key);
      if (kind !== "rollback")
        await prisma.registrationReservation.create({ data });
      let now =
        kind === "rollback" ? createdAt : new Date(expiresAt.getTime() - 1);
      const [backend] = await consumer.$queryRaw<
        Array<{ pid: number }>
      >`SELECT pg_backend_pid() AS pid`;
      const locked = deferred<number>();
      const release = deferred<void>();
      const holder = prisma.$transaction(async (tx) => {
        if (kind === "rollback")
          await tx.registrationReservation.create({ data });
        else
          await tx.$queryRaw`SELECT id FROM registration_reservations WHERE id = ${data.id}::uuid FOR UPDATE`;
        const [pid] = await tx.$queryRaw<
          Array<{ pid: number }>
        >`SELECT pg_backend_pid() AS pid`;
        locked.resolve(pid!.pid);
        await release.promise;
        if (kind === "rollback") throw new Error("synthetic rollback");
      });
      void holder.catch(() => undefined);
      let pending:
        | Promise<
            | Awaited<ReturnType<typeof reserveRegistrationIdentity>>
            | Awaited<ReturnType<typeof lockLiveRegistrationReservation>>
            | boolean
          >
        | undefined;
      try {
        const holderPid = await Promise.race([
          locked.promise,
          holder.then(() => {
            throw new Error("Holder ended before lock");
          }),
        ]);
        pending =
          kind === "read"
            ? consumer.$transaction((tx) =>
                lockLiveRegistrationReservation(tx, identity, () => now),
              )
            : kind === "consume"
              ? consumer.$transaction((tx) =>
                  verifyAndConsumeRegistrationCode(
                    tx,
                    identity,
                    "ABCDEFGH",
                    key,
                    () => now,
                  ),
                )
              : reserveRegistrationIdentity(consumer, identity, key, () => now);
        void pending.catch(() => undefined);
        await waitForBlock(backend!.pid, holderPid);
        if (kind !== "rollback") now = expiresAt;
        release.resolve();
        if (kind === "rollback")
          await expect(holder).rejects.toThrow("synthetic rollback");
        else await holder;
        const result = await pending;
        if (kind === "read" || kind === "consume") {
          expect(result).toBe(kind === "read" ? null : false);
          expect(
            await prisma.registrationReservation.findUnique({
              where: { id: data.id },
            }),
          ).toEqual({ ...data, attemptCount: 0, consumedAt: null });
        } else {
          expect(result).toMatchObject({ status: "created" });
          if (
            !result ||
            typeof result !== "object" ||
            !("status" in result) ||
            result.status !== "created"
          )
            throw new Error("No committed reservation result");
          const rows = await prisma.registrationReservation.findMany({
            where: identity,
          });
          expect(rows).toHaveLength(1);
          expect(rows[0]!.id).not.toBe(data.id);
          expect(rows[0]!.createdAt).toEqual(now);
          expect(rows[0]!.id).toBe(result.challengeId);
          expect(
            verifyRegistrationCode(
              result.challengeId,
              result.code,
              rows[0]!.codeDigest,
              key,
            ),
          ).toBe(true);
        }
      } finally {
        release.resolve();
        await Promise.allSettled(pending ? [holder, pending] : [holder]);
      }
    },
  );
});
