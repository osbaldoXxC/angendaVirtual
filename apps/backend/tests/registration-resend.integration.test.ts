import { randomBytes, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
import { reserveRegistrationIdentity } from "../src/registration-reserve.js";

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
