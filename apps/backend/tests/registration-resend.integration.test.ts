import { randomBytes, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
import { reserveRegistrationIdentity } from "../src/registration-reserve.js";
import { reserveRegistrationResend } from "../src/registration-resend.js";
import { verifyRegistrationCode } from "../src/registration-code.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1")
  throw new Error("Synthetic DB consent required");
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test")
  throw new Error("Only local agenda_test allowed");
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const locals: string[] = [];
const key = randomBytes(32);
function identity() {
  const localPart = `Synthetic+${randomUUID()}`;
  locals.push(localPart);
  return { localPart, domainAscii: "example.invalid" };
}
afterAll(async () => {
  const where = { localPart: { in: locals } };
  await prisma.registrationResendEvent.deleteMany({ where });
  await prisma.registrationResendQuota.deleteMany({ where });
  await prisma.registrationReservation.deleteMany({ where });
  await prisma.$disconnect();
});
describe("durable registration resend reservations", () => {
  it("rotates at 120 seconds, preserves attempts and has one winner under concurrency", async () => {
    const email = identity(),
      start = new Date();
    const issued = await reserveRegistrationIdentity(
      prisma,
      email,
      key,
      () => start,
    );
    if (issued.status !== "created") throw new Error("No synthetic challenge");
    await prisma.registrationReservation.update({
      where: { id: issued.challengeId },
      data: { attemptCount: 4 },
    });
    const resend = (offset: number, secret = key) =>
      reserveRegistrationResend(
        prisma,
        email,
        secret,
        () => new Date(start.getTime() + offset),
      );
    expect(await resend(119999)).toEqual({ status: "denied" });
    const before = await prisma.registrationReservation.findUniqueOrThrow({
      where: { id: issued.challengeId },
    });
    await expect(resend(120000, Buffer.alloc(0))).rejects.toThrow();
    expect(
      await prisma.registrationReservation.findUnique({
        where: { id: issued.challengeId },
      }),
    ).toEqual(before);
    expect(await prisma.registrationResendEvent.count({ where: email })).toBe(
      0,
    );
    const results = await Promise.all([resend(120000), resend(120000)]);
    expect(
      results.filter((result) => result.status === "reserved"),
    ).toHaveLength(1);
    const rotated = results.find((result) => result.status === "reserved");
    if (!rotated || rotated.status !== "reserved")
      throw new Error("No synthetic resend");
    const row = await prisma.registrationReservation.findUniqueOrThrow({
      where: { id: issued.challengeId },
    });
    expect(row.attemptCount).toBe(4);
    expect(row.expiresAt).toEqual(before.expiresAt);
    expect(rotated.codeExpiresAt.getTime()).toBe(start.getTime() + 720000);
    expect(
      verifyRegistrationCode(row.id, issued.code, row.codeDigest, key),
    ).toBe(false);
    expect(
      verifyRegistrationCode(row.id, rotated.code, row.codeDigest, key),
    ).toBe(true);
  });
  it("enforces the rolling window and permits its exact open left boundary", async () => {
    const email = identity(),
      start = new Date();
    await reserveRegistrationIdentity(prisma, email, key, () => start);
    const resend = (offset: number) =>
      reserveRegistrationResend(
        prisma,
        email,
        key,
        () => new Date(start.getTime() + offset),
      );
    for (const offset of [120000, 240000, 360000])
      expect((await resend(offset)).status).toBe("reserved");
    expect((await resend(480000)).status).toBe("denied");
    expect((await resend(1919999)).status).toBe("denied");
    expect((await resend(1920000)).status).toBe("reserved");
    expect(await prisma.registrationResendEvent.count({ where: email })).toBe(
      4,
    );
  });
  it("keeps quota events when an expired challenge is replaced", async () => {
    const email = identity();
    const now = new Date();
    await reserveRegistrationIdentity(prisma, email, key, () => now);
    await prisma.registrationResendQuota.create({ data: email });
    const event = await prisma.registrationResendEvent.create({
      data: { id: randomUUID(), ...email, reservedAt: now },
    });
    await reserveRegistrationIdentity(
      prisma,
      email,
      key,
      () => new Date(now.getTime() + 86400000),
    );
    expect(
      await prisma.registrationResendEvent.findUnique({
        where: { id: event.id },
      }),
    ).toEqual(event);
    await expect(
      prisma.registrationResendQuota.delete({
        where: { localPart_domainAscii: email },
      }),
    ).rejects.toMatchObject({ code: "P2003" });
    await prisma.registrationResendEvent.update({
      where: { id: event.id },
      data: { status: "PROVIDER_FAILED" },
    });
    await expect(
      prisma.registrationResendEvent.update({
        where: { id: event.id },
        data: { status: "RESERVED" },
      }),
    ).rejects.toThrow();
  });
});
