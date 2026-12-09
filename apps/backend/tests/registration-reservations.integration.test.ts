import { createIntegratedJournalFixture } from "./fixtures/integrated-journal.js";
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { lockLiveRegistrationReservation } from "../src/registration-reservation.js";
import { reserveRegistrationIdentity as reserveIdentity } from "../src/registration-reserve.js";
import { verifyRegistrationCode } from "../src/registration-code.js";
import { verifyAndConsumeRegistrationCode } from "../src/registration-consume.js";

function reserveRegistrationIdentity(
  prisma: Parameters<typeof reserveIdentity>[0],
  identity: Parameters<typeof reserveIdentity>[1],
  key: Uint8Array,
  clock: () => Date,
) {
  return reserveIdentity(
    prisma,
    identity,
    key,
    clock,
    journalFixture.journal(),
  );
}
const journalFixture = createIntegratedJournalFixture();
const { prisma } = journalFixture;
beforeAll(() => journalFixture.setup(), 60000);
const ids: string[] = [];
const key = randomBytes(32);
function fixture() {
  const id = randomUUID();
  ids.push(id);
  const createdAt = new Date();
  return {
    id,
    localPart: `Synthetic+${id}`,
    domainAscii: "example.invalid",
    codeDigest: "a".repeat(64),
    createdAt,
    expiresAt: new Date(createdAt.getTime() + 86400000),
    codeExpiresAt: new Date(createdAt.getTime() + 86400000),
  };
}
afterAll(async () => {
  await prisma.registrationReservation.deleteMany({
    where: { id: { in: ids } },
  });
  await journalFixture.teardown();
});
async function reserve(
  data: ReturnType<typeof fixture>,
  time: Date,
  secret = key,
) {
  const result = await reserveRegistrationIdentity(
    prisma,
    { localPart: data.localPart, domainAscii: data.domainAscii },
    secret,
    () => time,
  );
  if (result.status === "created") ids.push(result.challengeId);
  return result;
}
describe("registration reservation constraints", () => {
  it("rejects an expired rotated code even while its challenge remains valid", async () => {
    const data = fixture();
    const issued = await reserve(data, data.createdAt);
    if (issued.status !== "created") throw new Error("No synthetic challenge");
    const codeExpiresAt = new Date(data.createdAt.getTime() + 600000);
    await prisma.registrationReservation.update({
      where: { id: issued.challengeId },
      data: { codeExpiresAt },
    });
    const identity = {
      localPart: data.localPart,
      domainAscii: data.domainAscii,
    };
    const attempt = (time: Date) =>
      prisma.$transaction((tx) =>
        verifyAndConsumeRegistrationCode(
          tx,
          identity,
          issued.code,
          key,
          () => time,
        ),
      );
    expect(await attempt(codeExpiresAt)).toBe(false);
    expect(await attempt(new Date(codeExpiresAt.getTime() - 1))).toBe(true);
  });
  it("serializes a correct code against the fifth failure", async () => {
    const data = fixture();
    const issued = await reserve(data, data.createdAt);
    if (issued.status !== "created") throw new Error("No synthetic challenge");
    await prisma.registrationReservation.update({
      where: { id: issued.challengeId },
      data: { attemptCount: 4 },
    });
    const identity = {
      localPart: data.localPart,
      domainAscii: data.domainAscii,
    };
    const attempt = (code: string) =>
      prisma.$transaction((tx) =>
        verifyAndConsumeRegistrationCode(
          tx,
          identity,
          code,
          key,
          () => data.createdAt,
        ),
      );
    const wrong = issued.code === "AAAAAAAA" ? "BBBBBBBB" : "AAAAAAAA";
    const outcomes = await Promise.all([attempt(issued.code), attempt(wrong)]);
    const state = await prisma.registrationReservation.findUniqueOrThrow({
      where: { id: issued.challengeId },
    });
    expect(outcomes[1]).toBe(false);
    if (outcomes[0]) {
      expect(state.attemptCount).toBe(4);
      expect(state.consumedAt).toEqual(data.createdAt);
    } else {
      expect(state.attemptCount).toBe(5);
      expect(state.consumedAt).toBeNull();
    }
    expect(await attempt(issued.code)).toBe(false);
  });
  it("does not mutate the reservation for an invalid HMAC key or internal input", async () => {
    const data = fixture();
    const issued = await reserve(data, data.createdAt);
    if (issued.status !== "created") throw new Error("No synthetic challenge");
    const identity = {
      localPart: data.localPart,
      domainAscii: data.domainAscii,
    };
    const before = await prisma.registrationReservation.findUniqueOrThrow({
      where: { id: issued.challengeId },
    });
    for (const [code, secret] of [
      [issued.code, Buffer.alloc(0)],
      ["invalid", key],
    ] as const) {
      await expect(
        prisma.$transaction((tx) =>
          verifyAndConsumeRegistrationCode(
            tx,
            identity,
            code,
            secret,
            () => data.createdAt,
          ),
        ),
      ).rejects.toThrow();
      expect(
        await prisma.registrationReservation.findUnique({
          where: { id: issued.challengeId },
        }),
      ).toEqual(before);
    }
  });
  it("consumes a correct code once under concurrency and cannot clear consumption", async () => {
    const data = fixture();
    const issued = await reserve(data, data.createdAt);
    if (issued.status !== "created") throw new Error("No synthetic challenge");
    const identity = {
      localPart: data.localPart,
      domainAscii: data.domainAscii,
    };
    const consume = () =>
      prisma.$transaction((tx) =>
        verifyAndConsumeRegistrationCode(
          tx,
          identity,
          issued.code,
          key,
          () => data.createdAt,
        ),
      );
    expect((await Promise.all([consume(), consume()])).sort()).toEqual([
      false,
      true,
    ]);
    await expect(
      prisma.registrationReservation.update({
        where: { id: issued.challengeId },
        data: { consumedAt: null },
      }),
    ).rejects.toThrow();
    expect(await consume()).toBe(false);
  });
  it("serializes five failed attempts and denies even a correct code afterwards", async () => {
    const data = fixture();
    const issued = await reserve(data, data.createdAt);
    if (issued.status !== "created") throw new Error("No synthetic challenge");
    const identity = {
      localPart: data.localPart,
      domainAscii: data.domainAscii,
    };
    const wrong = issued.code === "AAAAAAAA" ? "BBBBBBBB" : "AAAAAAAA";
    const attempt = (code: string) =>
      prisma.$transaction((tx) =>
        verifyAndConsumeRegistrationCode(
          tx,
          identity,
          code,
          key,
          () => data.createdAt,
        ),
      );
    expect(
      await Promise.all(Array.from({ length: 5 }, () => attempt(wrong))),
    ).toEqual(Array(5).fill(false));
    expect(await attempt(issued.code)).toBe(false);
    expect(
      (
        await prisma.registrationReservation.findUniqueOrThrow({
          where: { id: issued.challengeId },
        })
      ).attemptCount,
    ).toBe(5);
  });
  it("rejects expiry without mutation and rolls back consumption with its caller", async () => {
    const data = fixture();
    const issued = await reserve(data, data.createdAt);
    if (issued.status !== "created") throw new Error("No synthetic challenge");
    const identity = {
      localPart: data.localPart,
      domainAscii: data.domainAscii,
    };
    const before = await prisma.registrationReservation.findUniqueOrThrow({
      where: { id: issued.challengeId },
    });
    expect(
      await prisma.$transaction((tx) =>
        verifyAndConsumeRegistrationCode(
          tx,
          identity,
          issued.code,
          key,
          () => data.expiresAt,
        ),
      ),
    ).toBe(false);
    expect(
      await prisma.registrationReservation.findUnique({
        where: { id: issued.challengeId },
      }),
    ).toEqual(before);
    await expect(
      prisma.$transaction(async (tx) => {
        expect(
          await verifyAndConsumeRegistrationCode(
            tx,
            identity,
            issued.code,
            key,
            () => data.createdAt,
          ),
        ).toBe(true);
        throw new Error("synthetic account step failure");
      }),
    ).rejects.toThrow("synthetic account step failure");
    expect(
      await prisma.registrationReservation.findUnique({
        where: { id: issued.challengeId },
      }),
    ).toEqual(before);
    expect(
      await prisma.$transaction((tx) =>
        verifyAndConsumeRegistrationCode(
          tx,
          identity,
          issued.code,
          key,
          () => new Date(data.expiresAt.getTime() - 1),
        ),
      ),
    ).toBe(true);
  });
  it("creates only one challenge and discloses no code to concurrent duplicates", async () => {
    const data = fixture();
    const results = await Promise.all([
      reserve(data, data.createdAt),
      reserve(data, data.createdAt),
    ]);
    const created = results.filter((result) => result.status === "created");
    expect(created).toHaveLength(1);
    expect(results.find((result) => result.status === "reserved")).toEqual({
      status: "reserved",
    });
    const result = created[0]!;
    const stored = await prisma.registrationReservation.findUniqueOrThrow({
      where: { id: result.challengeId },
    });
    expect(
      verifyRegistrationCode(stored.id, result.code, stored.codeDigest, key),
    ).toBe(true);
  });
  it("does not replace an active exhausted challenge or reset its attempts", async () => {
    const data = fixture();
    const before = await prisma.registrationReservation.create({
      data: { ...data, attemptCount: 5 },
    });
    expect(await reserve(data, new Date(data.expiresAt.getTime() - 1))).toEqual(
      { status: "reserved" },
    );
    expect(
      await prisma.registrationReservation.findUnique({
        where: { id: data.id },
      }),
    ).toEqual(before);
  });
  it("releases an expired reservation atomically, preserving it on failure", async () => {
    const data = fixture();
    const before = await prisma.registrationReservation.create({ data });
    await expect(
      reserve(data, data.expiresAt, Buffer.alloc(0)),
    ).rejects.toThrow();
    expect(
      await prisma.registrationReservation.findUnique({
        where: { id: data.id },
      }),
    ).toEqual(before);
    const outcomes = await Promise.all([
      reserve(data, data.expiresAt),
      reserve(data, data.expiresAt),
    ]);
    expect(
      outcomes.filter((result) => result.status === "created"),
    ).toHaveLength(1);
    expect(
      outcomes.filter((result) => result.status === "reserved"),
    ).toHaveLength(1);
    expect(
      await prisma.registrationReservation.findUnique({
        where: { id: data.id },
      }),
    ).toBeNull();
    const next = await prisma.registrationReservation.findUniqueOrThrow({
      where: {
        localPart_domainAscii: {
          localPart: data.localPart,
          domainAscii: data.domainAscii,
        },
      },
    });
    expect(next.createdAt).toEqual(data.expiresAt);
    expect(next.expiresAt.getTime()).toBe(data.expiresAt.getTime() + 86400000);
  });
  it("excludes expired or exhausted reservations without a cleanup job", async () => {
    const data = fixture();
    await prisma.registrationReservation.create({ data });
    const identity = {
      localPart: data.localPart,
      domainAscii: data.domainAscii,
    };
    const read = (time: Date) =>
      prisma.$transaction((tx) =>
        lockLiveRegistrationReservation(tx, identity, () => time),
      );
    expect(await read(new Date(data.expiresAt.getTime() - 1))).toMatchObject({
      id: data.id,
    });
    expect(await read(data.expiresAt)).toBeNull();
    expect(await read(new Date(data.expiresAt.getTime() + 1))).toBeNull();
    await expect(read(new Date(NaN))).rejects.toThrow("Valid server clock");
    await prisma.registrationReservation.update({
      where: { id: data.id },
      data: { attemptCount: 5 },
    });
    expect(await read(data.createdAt)).toBeNull();
    expect(
      await prisma.registrationReservation.count({ where: { id: data.id } }),
    ).toBe(1);
  });
  it("admits one challenge for an identity under concurrent inserts", async () => {
    const data = fixture();
    const other = fixture();
    const results = await Promise.allSettled([
      prisma.registrationReservation.create({ data }),
      prisma.registrationReservation.create({
        data: { ...data, id: other.id },
      }),
    ]);
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      results.find((result) => result.status === "rejected"),
    ).toMatchObject({ reason: { code: "P2002" } });
    await prisma.registrationReservation.create({
      data: {
        ...data,
        id: fixture().id,
        localPart: data.localPart.toLowerCase(),
      },
    });
    expect(await prisma.user.count({ where: { id: { in: ids } } })).toBe(0);
  });
  it("rejects invalid digest, attempts, domain and lifetime", async () => {
    const data = fixture();
    for (const invalid of [
      { codeDigest: "not-a-digest" },
      { attemptCount: -1 },
      { attemptCount: 6 },
      { domainAscii: "EXAMPLE.invalid" },
      { localPart: "" },
      { expiresAt: new Date(data.expiresAt.getTime() + 1) },
    ]) {
      await expect(
        prisma.registrationReservation.create({
          data: { ...data, ...invalid },
        }),
      ).rejects.toThrow();
    }
  });
  it("preserves identity, expiry and attempts during updates", async () => {
    const data = fixture();
    await prisma.registrationReservation.create({
      data: { ...data, attemptCount: 4 },
    });
    for (const change of [
      { id: randomUUID() },
      { localPart: "different" },
      { domainAscii: "other.invalid" },
      { attemptCount: 0 },
      { createdAt: new Date(data.createdAt.getTime() + 1) },
    ]) {
      await expect(
        prisma.registrationReservation.update({
          where: { id: data.id },
          data: change,
        }),
      ).rejects.toThrow();
    }
    const rotated = await prisma.registrationReservation.update({
      where: { id: data.id },
      data: { codeDigest: "b".repeat(64) },
    });
    expect(rotated.attemptCount).toBe(4);
    expect(rotated.expiresAt).toEqual(data.expiresAt);
  });
});
