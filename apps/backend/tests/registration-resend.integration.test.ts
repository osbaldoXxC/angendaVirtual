import { randomBytes, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
import { reserveRegistrationIdentity } from "../src/registration-reserve.js";
import { reserveRegistrationResend } from "../src/registration-resend.js";
import { verifyRegistrationCode } from "../src/registration-code.js";
import { dispatchRegistrationResend } from "../src/registration-email-dispatch.js";
import { verifyAndConsumeRegistrationCode } from "../src/registration-consume.js";
import {
  requestRegistrationResend,
  type RegistrationVerificationMail,
} from "../src/registration-resend-request.js";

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
  it.each(["correct", "fifth-failure"] as const)(
    "serializes rotation against %s verification",
    async (kind) => {
      const email = identity(),
        start = new Date();
      const issued = await reserveRegistrationIdentity(
        prisma,
        email,
        key,
        () => start,
      );
      if (issued.status !== "created")
        throw new Error("No synthetic challenge");
      if (kind === "fifth-failure")
        await prisma.registrationReservation.update({
          where: { id: issued.challengeId },
          data: { attemptCount: 4 },
        });
      const code =
        kind === "correct"
          ? issued.code
          : issued.code === "AAAAAAAA"
            ? "BBBBBBBB"
            : "AAAAAAAA";
      const now = new Date(start.getTime() + 120000);
      const [slot, verified] = await Promise.all([
        reserveRegistrationResend(prisma, email, key, () => now),
        prisma.$transaction((tx) =>
          verifyAndConsumeRegistrationCode(tx, email, code, key, () => now),
        ),
      ]);
      const row = await prisma.registrationReservation.findUniqueOrThrow({
        where: { id: issued.challengeId },
      });
      if (kind === "fifth-failure") {
        expect(verified).toBe(false);
        expect(row.attemptCount).toBe(5);
        expect(row.consumedAt).toBeNull();
        if (slot.status === "reserved")
          expect(
            await prisma.$transaction((tx) =>
              verifyAndConsumeRegistrationCode(
                tx,
                email,
                slot.code,
                key,
                () => now,
              ),
            ),
          ).toBe(false);
      } else if (slot.status === "reserved") {
        expect(verified).toBe(false);
        expect(row.attemptCount).toBe(1);
        expect(row.consumedAt).toBeNull();
      } else {
        expect(verified).toBe(true);
        expect(row.consumedAt).toEqual(now);
      }
      expect(await prisma.registrationResendEvent.count({ where: email })).toBe(
        slot.status === "reserved" ? 1 : 0,
      );
    },
  );
  it("returns no account state for absent, throttled, accepted or provider-failed requests", async () => {
    const email = identity(),
      absent = identity(),
      start = new Date();
    await reserveRegistrationIdentity(prisma, email, key, () => start);
    let now = new Date(start.getTime() + 120000),
      fail = false;
    const observed: Array<{
      mail: RegistrationVerificationMail;
      status: string;
      matches: boolean;
    }> = [];
    const provider = async (
      mail: RegistrationVerificationMail,
    ): Promise<"accepted"> => {
      const event = await prisma.registrationResendEvent.findUniqueOrThrow({
        where: { id: mail.idempotencyKey },
      });
      const row = await prisma.registrationReservation.findUniqueOrThrow({
        where: { id: event.challengeId! },
      });
      observed.push({
        mail,
        status: event.status,
        matches: verifyRegistrationCode(row.id, mail.code, row.codeDigest, key),
      });
      if (fail) throw new Error("synthetic unavailable provider");
      return "accepted";
    };
    const request = (target = email) =>
      requestRegistrationResend(prisma, target, key, provider, () => now);
    expect(await request(absent)).toBeUndefined();
    expect(await request()).toBeUndefined();
    expect(await request()).toBeUndefined();
    expect(observed).toHaveLength(1);
    expect(observed[0]!.status).toBe("SENDING");
    expect(observed[0]!.matches).toBe(true);
    expect(observed[0]!.mail.identity).toEqual(email);
    now = new Date(start.getTime() + 240000);
    fail = true;
    expect(await request()).toBeUndefined();
    const events = await prisma.registrationResendEvent.findMany({
      where: email,
      orderBy: { reservedAt: "asc" },
    });
    expect(events.map((event) => event.status)).toEqual([
      "PROVIDER_ACCEPTED",
      "PROVIDER_FAILED",
    ]);
    expect(
      events.some((event) =>
        JSON.stringify(event).includes(observed[0]!.mail.code),
      ),
    ).toBe(false);
  });
  it("does not refund any of three failed provider attempts", async () => {
    const email = identity(),
      start = new Date();
    await reserveRegistrationIdentity(prisma, email, key, () => start);
    for (const offset of [120000, 240000, 360000]) {
      const now = new Date(start.getTime() + offset);
      const slot = await reserveRegistrationResend(
        prisma,
        email,
        key,
        () => now,
      );
      if (slot.status !== "reserved") throw new Error("No synthetic resend");
      expect(
        await dispatchRegistrationResend(
          prisma,
          slot.eventId,
          async () => {
            throw new Error("synthetic unavailable provider");
          },
          () => now,
        ),
      ).toBe("provider-failed");
    }
    expect(
      await reserveRegistrationResend(
        prisma,
        email,
        key,
        () => new Date(start.getTime() + 480000),
      ),
    ).toEqual({ status: "denied" });
    expect(
      await prisma.registrationResendEvent.count({
        where: { ...email, status: "PROVIDER_FAILED" },
      }),
    ).toBe(3);
  });
  it("allows only one concurrent request to reserve the last available slot", async () => {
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
    await resend(120000);
    await resend(240000);
    expect(
      (await Promise.all([resend(360000), resend(360000)]))
        .map((result) => result.status)
        .sort(),
    ).toEqual(["denied", "reserved"]);
    expect(await prisma.registrationResendEvent.count({ where: email })).toBe(
      3,
    );
  });
  it("preserves effective quota through registration repetition and expiry replacement", async () => {
    const email = identity(),
      start = new Date(),
      day = 86400000;
    await reserveRegistrationIdentity(prisma, email, key, () => start);
    const resend = (offset: number) =>
      reserveRegistrationResend(
        prisma,
        email,
        key,
        () => new Date(start.getTime() + offset),
      );
    for (const offset of [day - 360000, day - 240000, day - 120000])
      expect((await resend(offset)).status).toBe("reserved");
    expect(
      (
        await reserveRegistrationIdentity(
          prisma,
          email,
          key,
          () => new Date(start.getTime() + day - 1),
        )
      ).status,
    ).toBe("reserved");
    expect(
      (
        await reserveRegistrationIdentity(
          prisma,
          email,
          key,
          () => new Date(start.getTime() + day),
        )
      ).status,
    ).toBe("created");
    expect((await resend(day + 120000)).status).toBe("denied");
    expect((await resend(day + 1440000)).status).toBe("reserved");
    expect(await prisma.registrationResendEvent.count({ where: email })).toBe(
      4,
    );
  });
  it("caps the rotated code at the original challenge deadline", async () => {
    const email = identity(),
      start = new Date();
    const issued = await reserveRegistrationIdentity(
      prisma,
      email,
      key,
      () => start,
    );
    if (issued.status !== "created") throw new Error("No synthetic challenge");
    const deadline = new Date(start.getTime() + 86400000);
    const slot = await reserveRegistrationResend(
      prisma,
      email,
      key,
      () => new Date(deadline.getTime() - 1),
    );
    if (slot.status !== "reserved") throw new Error("No synthetic resend");
    expect(slot.codeExpiresAt).toEqual(deadline);
    const row = await prisma.registrationReservation.findUniqueOrThrow({
      where: { id: issued.challengeId },
    });
    expect(row.expiresAt).toEqual(deadline);
    expect(row.createdAt).toEqual(start);
    expect(
      await prisma.$transaction((tx) =>
        verifyAndConsumeRegistrationCode(
          tx,
          email,
          slot.code,
          key,
          () => deadline,
        ),
      ),
    ).toBe(false);
    expect(
      await prisma.$transaction((tx) =>
        verifyAndConsumeRegistrationCode(
          tx,
          email,
          slot.code,
          key,
          () => new Date(deadline.getTime() - 1),
        ),
      ),
    ).toBe(true);
  });
  it.each(["expired", "consumed", "exhausted"] as const)(
    "denies reserving a resend for %s challenges",
    async (kind) => {
      const email = identity(),
        start = new Date();
      const issued = await reserveRegistrationIdentity(
        prisma,
        email,
        key,
        () => start,
      );
      if (issued.status !== "created")
        throw new Error("No synthetic challenge");
      const now = new Date(
        start.getTime() + (kind === "expired" ? 86400000 : 120000),
      );
      if (kind === "consumed")
        await prisma.$transaction((tx) =>
          verifyAndConsumeRegistrationCode(
            tx,
            email,
            issued.code,
            key,
            () => now,
          ),
        );
      if (kind === "exhausted")
        await prisma.registrationReservation.update({
          where: { id: issued.challengeId },
          data: { attemptCount: 5 },
        });
      expect(
        await reserveRegistrationResend(prisma, email, key, () => now),
      ).toEqual({ status: "denied" });
      expect(await prisma.registrationResendEvent.count({ where: email })).toBe(
        0,
      );
    },
  );
  it.each(["expired", "consumed", "rotated", "exhausted"] as const)(
    "does not dispatch an event that became %s",
    async (kind) => {
      const email = identity(),
        start = new Date();
      await reserveRegistrationIdentity(prisma, email, key, () => start);
      const time = new Date(start.getTime() + 120000);
      const slot = await reserveRegistrationResend(
        prisma,
        email,
        key,
        () => time,
      );
      if (slot.status !== "reserved") throw new Error("No synthetic resend");
      if (kind === "consumed")
        expect(
          await prisma.$transaction((tx) =>
            verifyAndConsumeRegistrationCode(
              tx,
              email,
              slot.code,
              key,
              () => time,
            ),
          ),
        ).toBe(true);
      if (kind === "rotated")
        expect(
          (
            await reserveRegistrationResend(
              prisma,
              email,
              key,
              () => new Date(start.getTime() + 240000),
            )
          ).status,
        ).toBe("reserved");
      if (kind === "exhausted")
        await prisma.registrationReservation.update({
          where: { id: slot.challengeId },
          data: { attemptCount: 5 },
        });
      let calls = 0;
      expect(
        await dispatchRegistrationResend(
          prisma,
          slot.eventId,
          async () => {
            calls++;
            return "accepted";
          },
          () =>
            kind === "expired"
              ? slot.codeExpiresAt
              : new Date(start.getTime() + 240000),
        ),
      ).toBe("not-attempted");
      expect(calls).toBe(0);
      expect(
        (
          await prisma.registrationResendEvent.findUniqueOrThrow({
            where: { id: slot.eventId },
          })
        ).status,
      ).toBe("RESERVED");
      await expect(
        prisma.registrationResendEvent.update({
          where: { id: slot.eventId },
          data: { challengeId: randomUUID() },
        }),
      ).rejects.toThrow();
    },
  );
  it("records provider failure once without restoring quota or the old code", async () => {
    const email = identity(),
      start = new Date();
    await reserveRegistrationIdentity(prisma, email, key, () => start);
    const slot = await reserveRegistrationResend(
      prisma,
      email,
      key,
      () => new Date(start.getTime() + 120000),
    );
    if (slot.status !== "reserved") throw new Error("No synthetic resend");
    const before = await prisma.registrationReservation.findUniqueOrThrow({
      where: { id: slot.challengeId },
    });
    let calls = 0;
    const providerKeys: string[] = [];
    const provider = async (id: string): Promise<"accepted"> => {
      calls++;
      providerKeys.push(id);
      throw new Error("synthetic provider failure");
    };
    const results = await Promise.all([
      dispatchRegistrationResend(
        prisma,
        slot.eventId,
        provider,
        () => new Date(start.getTime() + 120000),
      ),
      dispatchRegistrationResend(
        prisma,
        slot.eventId,
        provider,
        () => new Date(start.getTime() + 120000),
      ),
    ]);
    expect(results.sort()).toEqual(["not-attempted", "provider-failed"]);
    expect(calls).toBe(1);
    expect(providerKeys).toEqual([slot.eventId]);
    expect(await prisma.registrationResendEvent.count({ where: email })).toBe(
      1,
    );
    expect(
      (
        await prisma.registrationResendEvent.findUniqueOrThrow({
          where: { id: slot.eventId },
        })
      ).status,
    ).toBe("PROVIDER_FAILED");
    expect(
      await prisma.registrationReservation.findUnique({
        where: { id: slot.challengeId },
      }),
    ).toEqual(before);
    expect(
      await reserveRegistrationResend(
        prisma,
        email,
        key,
        () => new Date(start.getTime() + 239999),
      ),
    ).toEqual({ status: "denied" });
    expect(
      await dispatchRegistrationResend(prisma, slot.eventId, provider),
    ).toBe("not-attempted");
  });
  it("records provider acceptance without claiming delivery", async () => {
    const email = identity(),
      start = new Date();
    await reserveRegistrationIdentity(prisma, email, key, () => start);
    const slot = await reserveRegistrationResend(
      prisma,
      email,
      key,
      () => new Date(start.getTime() + 120000),
    );
    if (slot.status !== "reserved") throw new Error("No synthetic resend");
    expect(
      await dispatchRegistrationResend(
        prisma,
        slot.eventId,
        async () => "accepted",
        () => new Date(start.getTime() + 120000),
      ),
    ).toBe("provider-accepted");
    expect(
      await dispatchRegistrationResend(
        prisma,
        slot.eventId,
        async () => "accepted",
        () => new Date(start.getTime() + 120000),
      ),
    ).toBe("not-attempted");
  });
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
      data: { status: "SENDING" },
    });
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
