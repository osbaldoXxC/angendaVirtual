import { randomBytes, randomUUID } from "node:crypto";
import { unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createIntegratedJournalFixture } from "./fixtures/integrated-journal.js";
import { createRegistrationService } from "../src/registration-service.js";
import { reserveRegistrationResend } from "../src/registration-resend.js";
import { dispatchRegistrationResend } from "../src/registration-email-dispatch.js";

const fixture = createIntegratedJournalFixture();
const { prisma } = fixture;
beforeAll(() => fixture.setup(), 60000);
afterAll(() => fixture.teardown());
const key = randomBytes(32);
const identity = {
  localPart: `guard+${randomUUID()}`,
  domainAscii: "example.invalid",
};
let now = new Date();
const provider = vi.fn(async () => "accepted" as const);
const service = (withJournal = true) =>
  createRegistrationService({
    prisma,
    ...(withJournal ? { journal: fixture.journal() } : {}),
    parseEmail: () => identity,
    provider,
    hmacKey: key,
    clock: () => now,
    readVerifiedRange: async () => `${"A".repeat(35)}:1`,
  });

describe("registration journal admission", () => {
  it("denies absent authority, pending intent and sealed generation before writes or provider", async () => {
    await expect(service(false).register({ email: "x" })).rejects.toThrow();
    const id = randomUUID();
    const path = join(fixture.journal().directory, `${id}.json`);
    await writeFile(
      path,
      JSON.stringify({
        version: 1,
        id,
        sessionId: randomUUID(),
        action: "LOGOUT",
        occurredAt: now.toISOString(),
        actorUserId: null,
        actorSessionId: null,
      }),
      { mode: 0o600 },
    );
    try {
      await expect(service().register({ email: "x" })).rejects.toThrow();
      await expect(service().resend({ email: "x" })).rejects.toThrow();
      await expect(
        service().verify({
          email: "x",
          code: "ABCDEFGH",
          password: "Synthetic password 123!",
        }),
      ).rejects.toThrow();
    } finally {
      await unlink(path);
    }
    await prisma.$executeRaw`UPDATE experimental_generation_fence SET state = 'SEALED'`;
    try {
      await expect(service().register({ email: "x" })).rejects.toThrow();
    } finally {
      await prisma.$executeRaw`UPDATE experimental_generation_fence SET state = 'ACTIVE'`;
    }
    expect(provider).not.toHaveBeenCalled();
    expect(await prisma.registrationReservation.count()).toBe(0);
  });
  it("does not resend after a claim and reports uncertainty when acknowledgement is blocked", async () => {
    await service().register({ email: "x" });
    now = new Date(now.getTime() + 120000);
    const slot = await reserveRegistrationResend(
      prisma,
      identity,
      key,
      () => now,
      fixture.journal(),
    );
    if (slot.status !== "reserved") throw new Error("Missing slot");
    const rejected = vi.fn(async () => "accepted" as const);
    await prisma.$executeRaw`UPDATE experimental_generation_fence SET state = 'SEALED'`;
    await expect(
      dispatchRegistrationResend(
        prisma,
        slot.eventId,
        rejected,
        () => now,
        fixture.journal(),
      ),
    ).rejects.toThrow();
    expect(rejected).not.toHaveBeenCalled();
    expect(
      (
        await prisma.registrationResendEvent.findUniqueOrThrow({
          where: { id: slot.eventId },
        })
      ).status,
    ).toBe("RESERVED");
    await prisma.$executeRaw`UPDATE experimental_generation_fence SET state = 'ACTIVE'`;
    const send = vi.fn(async () => {
      await prisma.$executeRaw`UPDATE experimental_generation_fence SET state = 'SEALED'`;
      return "accepted" as const;
    });
    expect(
      await dispatchRegistrationResend(
        prisma,
        slot.eventId,
        send,
        () => now,
        fixture.journal(),
      ),
    ).toBe("unconfirmed");
    await prisma.$executeRaw`UPDATE experimental_generation_fence SET state = 'ACTIVE'`;
    expect(
      await dispatchRegistrationResend(
        prisma,
        slot.eventId,
        send,
        () => now,
        fixture.journal(),
      ),
    ).toBe("not-attempted");
    expect(send).toHaveBeenCalledTimes(1);
    expect(
      (
        await prisma.registrationResendEvent.findUniqueOrThrow({
          where: { id: slot.eventId },
        })
      ).status,
    ).toBe("SENDING");
  });
});
