import { randomBytes, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it, vi } from "vitest";
import { digestLoginCode, verifyLoginCode } from "../src/login-code.js";
import { createLoginResendService } from "../src/login-resend.js";
import { createLoginStartService } from "../src/login-start.js";
import { hashPasswordBytes } from "../src/password-hash.js";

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
const hmacKey = randomBytes(32);
const issuanceIpKey = randomBytes(32);
const userIds: string[] = [];
let testIpSequence = 1;

function nextTestIp() {
  return `198.51.100.${testIpSequence++}`;
}

afterAll(async () => {
  const challenges = await prisma.loginChallenge.findMany({
    where: { userId: { in: userIds } },
    select: { id: true },
  });
  await prisma.loginResendEvent.deleteMany({
    where: { challengeId: { in: challenges.map(({ id }) => id) } },
  });
  await prisma.loginChallenge.deleteMany({
    where: { userId: { in: userIds } },
  });
  const sessions = await prisma.authSession.findMany({
    where: { userId: { in: userIds } },
    select: { id: true },
  });
  await prisma.refreshToken.deleteMany({
    where: { sessionId: { in: sessions.map(({ id }) => id) } },
  });
  await prisma.authSession.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.userCredential.deleteMany({
    where: { userId: { in: userIds } },
  });
  await prisma.calendar.deleteMany({ where: { ownerId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
  hmacKey.fill(0);
  issuanceIpKey.fill(0);
});

const password = "Synthetic LOGIN password 57!";

async function fixture() {
  const userId = randomUUID();
  userIds.push(userId);
  const identity = {
    localPart: `resend+${randomUUID()}`,
    domainAscii: "example.invalid",
  };
  const email = `${identity.localPart}@${identity.domainAscii}`;
  const now = new Date("2026-02-03T04:05:06.000Z");
  const mails: Array<{
    identity: typeof identity;
    code: string;
    expiresAt: Date;
    idempotencyKey: string;
  }> = [];
  const provider = vi.fn(async (mail: (typeof mails)[number]) => {
    mails.push(mail);
    return "accepted" as const;
  });
  const reserveAdmission = vi.fn(async () => true);
  const admit = vi.fn(async () => true);
  const start = createLoginStartService({
    prisma,
    reserveAdmission,
    provider,
    hmacKey,
    issuanceIpKey,
    clock: () => now,
  });
  const passwordHash = await hashPasswordBytes(Buffer.from(password));
  await prisma.user.create({ data: { id: userId } });
  await prisma.userCredential.create({
    data: {
      userId,
      ...identity,
      passwordHash,
      verifiedAt: new Date(now.getTime() - 86_400_000),
    },
  });
  const attempt = await start.start({ email, password, ip: nextTestIp() });
  if (!attempt) throw new Error("Synthetic LOGIN challenge was not issued");
  const resend = createLoginResendService({
    prisma,
    hmacKey,
    clock: () => now,
    provider,
    admit,
  });
  const request = (
    requestId = randomUUID(),
    token = attempt.attemptToken,
    challengeId = attempt.challengeId,
  ) =>
    resend.resend({
      challengeId,
      attemptToken: token,
      requestId,
      ip: "127.0.0.1",
    });
  return {
    userId,
    identity,
    email,
    now,
    mails,
    provider,
    admit,
    attempt,
    resend,
    request,
  };
}

describe("durable LOGIN resend reservations (synthetic PostgreSQL)", () => {
  it("denies foreign tokens and enforces the initial 120-second cooldown", async () => {
    const f = await fixture();
    const before = await prisma.loginChallenge.findUniqueOrThrow({
      where: { id: f.attempt.challengeId },
    });

    await f.request(randomUUID(), randomBytes(32).toString("base64url"));
    expect(f.provider).toHaveBeenCalledTimes(1);
    expect(await prisma.loginResendEvent.count()).toBe(0);
    expect(
      await prisma.loginChallenge.findUniqueOrThrow({
        where: { id: f.attempt.challengeId },
      }),
    ).toEqual(before);

    f.now.setTime(f.now.getTime() + 119_999);
    await f.request();
    expect(f.provider).toHaveBeenCalledTimes(1);
    expect(await prisma.loginResendEvent.count()).toBe(0);
    expect(
      await prisma.loginChallenge.findUniqueOrThrow({
        where: { id: f.attempt.challengeId },
      }),
    ).toEqual(before);

    f.now.setTime(f.now.getTime() + 1);
    await f.request();
    expect(f.provider).toHaveBeenCalledTimes(2);
    const event = await prisma.loginResendEvent.findFirstOrThrow({
      where: { challengeId: f.attempt.challengeId },
    });
    expect(event.reservedAt).toEqual(f.now);
    expect(event.codeDigest).toBe(
      digestLoginCode(f.attempt.challengeId, f.mails[1]!.code, hmacKey),
    );
  });

  it("rotates at 120 seconds, keeps the original TTL and attempt count, and enforces identity quota across challenges", async () => {
    const f = await fixture();
    const originalMail = f.mails[0]!;
    await prisma.loginChallenge.update({
      where: { id: f.attempt.challengeId },
      data: { attemptCount: 2 },
    });
    const challengeBefore = await prisma.loginChallenge.findUniqueOrThrow({
      where: { id: f.attempt.challengeId },
    });

    await f.request();
    expect(f.provider).toHaveBeenCalledTimes(1);
    f.now.setTime(f.now.getTime() + 120_000);
    await f.request();
    expect(f.provider).toHaveBeenCalledTimes(2);
    const firstEvent = await prisma.loginResendEvent.findFirstOrThrow({
      where: { challengeId: f.attempt.challengeId },
    });
    expect(firstEvent.status).toBe("PROVIDER_ACCEPTED");
    expect(firstEvent.reservedAt).toEqual(f.now);
    expect(firstEvent.codeDigest).toBe(
      digestLoginCode(f.attempt.challengeId, f.mails[1]!.code, hmacKey),
    );

    const rotated = await prisma.loginChallenge.findUniqueOrThrow({
      where: { id: f.attempt.challengeId },
    });
    expect(rotated.attemptCount).toBe(2);
    expect(rotated.createdAt).toEqual(challengeBefore.createdAt);
    expect(rotated.expiresAt).toEqual(challengeBefore.expiresAt);
    expect(f.mails[1]!.expiresAt).toEqual(originalMail.expiresAt);
    expect(
      verifyLoginCode(
        f.attempt.challengeId,
        originalMail.code,
        rotated.codeDigest,
        hmacKey,
      ),
    ).toBe(false);
    expect(
      verifyLoginCode(
        f.attempt.challengeId,
        f.mails[1]!.code,
        rotated.codeDigest,
        hmacKey,
      ),
    ).toBe(true);

    f.now.setTime(f.now.getTime() + 120_000);
    await f.request();
    f.now.setTime(f.now.getTime() + 120_000);
    await f.request();
    expect(f.provider).toHaveBeenCalledTimes(4);

    f.now.setTime(challengeBefore.expiresAt.getTime() + 1);
    const next = await createLoginStartService({
      prisma,
      reserveAdmission: vi.fn(async () => true),
      provider: f.provider,
      hmacKey,
      issuanceIpKey,
      clock: () => f.now,
    }).start({ email: f.email, password, ip: "127.0.0.1" });
    expect(next).not.toBeNull();
    f.now.setTime(f.now.getTime() + 120_000);
    await f.resend.resend({
      challengeId: next!.challengeId,
      attemptToken: next!.attemptToken,
      requestId: randomUUID(),
      ip: "127.0.0.1",
    });
    expect(f.provider).toHaveBeenCalledTimes(5);
    expect(
      await prisma.loginResendEvent.count({
        where: { challenge: { userId: f.userId } },
      }),
    ).toBe(3);
  });

  it("serializes concurrent requests and rejects requestId replay after cooldown", async () => {
    const f = await fixture();
    f.now.setTime(f.now.getTime() + 120_000);
    const requestId = randomUUID();
    await Promise.all([f.request(requestId), f.request(requestId)]);
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(
      await prisma.loginResendEvent.count({
        where: { challengeId: f.attempt.challengeId },
      }),
    ).toBe(1);

    f.now.setTime(f.now.getTime() + 120_000);
    await f.request(requestId);
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(
      await prisma.loginResendEvent.count({
        where: { challengeId: f.attempt.challengeId },
      }),
    ).toBe(1);
  });

  it.each(["expired", "consumed", "exhausted"] as const)(
    "does not reserve or send for a %s challenge",
    async (kind) => {
      const f = await fixture();
      if (kind === "expired") {
        f.now.setTime(f.now.getTime() + 600_000);
      } else if (kind === "consumed") {
        f.now.setTime(f.now.getTime() + 120_000);
        await prisma.loginChallenge.update({
          where: { id: f.attempt.challengeId },
          data: { consumedAt: f.now },
        });
      } else {
        f.now.setTime(f.now.getTime() + 120_000);
        await prisma.loginChallenge.update({
          where: { id: f.attempt.challengeId },
          data: { attemptCount: 5 },
        });
      }
      await f.request();
      expect(f.provider).toHaveBeenCalledTimes(1);
      expect(f.admit).not.toHaveBeenCalled();
      expect(
        await prisma.loginResendEvent.count({
          where: { challengeId: f.attempt.challengeId },
        }),
      ).toBe(0);
    },
  );

  it("records a provider failure once and never retries the same event", async () => {
    const f = await fixture();
    f.provider.mockRejectedValueOnce(new Error("Synthetic provider failure"));
    f.now.setTime(f.now.getTime() + 120_000);
    const requestId = randomUUID();
    await f.request(requestId);
    expect(f.provider).toHaveBeenCalledTimes(2);
    const event = await prisma.loginResendEvent.findUniqueOrThrow({
      where: {
        challengeId_requestId: {
          challengeId: f.attempt.challengeId,
          requestId,
        },
      },
    });
    expect(event.status).toBe("PROVIDER_FAILED");
    f.now.setTime(f.now.getTime() + 120_000);
    await f.request(requestId);
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(
      await prisma.loginResendEvent.findUniqueOrThrow({
        where: { id: event.id },
      }),
    ).toEqual(event);
  });

  it("keeps code material out of persisted events", async () => {
    const f = await fixture();
    f.now.setTime(f.now.getTime() + 120_000);
    await f.request();
    const events = await prisma.loginResendEvent.findMany({
      where: { challengeId: f.attempt.challengeId },
    });
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events)).not.toContain(f.mails[1]!.code);
    expect(events[0]!.codeDigest).toBe(
      digestLoginCode(f.attempt.challengeId, f.mails[1]!.code, hmacKey),
    );
  });
});
