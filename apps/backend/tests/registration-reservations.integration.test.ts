import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
import { lockLiveRegistrationReservation } from "../src/registration-reservation.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1")
  throw new Error("Synthetic database consent required");
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test")
  throw new Error("Only isolated local agenda_test database is allowed");
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const ids: string[] = [];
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
  };
}
afterAll(async () => {
  await prisma.registrationReservation.deleteMany({
    where: { id: { in: ids } },
  });
  await prisma.$disconnect();
});
describe("registration reservation constraints", () => {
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
