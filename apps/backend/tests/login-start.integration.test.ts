import { randomBytes, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it, vi } from "vitest";
import { completeLoginAndIssueSession } from "../src/complete-login.js";
import { digestLoginCode } from "../src/login-code.js";
import { digestLoginIssuanceIp } from "../src/login-issuance-quota.js";
import { createLoginStartService } from "../src/login-start.js";
import { digestOpaqueToken, generateOpaqueToken } from "../src/opaque-token.js";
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
let fixtureClockMs = Date.parse("2026-01-02T03:04:05.000Z");

function nextTestIp() {
  return `198.51.100.${testIpSequence++}`;
}

function nextFixtureTime() {
  const now = new Date(fixtureClockMs);
  fixtureClockMs += 2 * 60 * 60_000;
  return now;
}

async function seedHistoricalIssuances(
  now: Date,
  rows: Array<{ issuanceIpDigest: string | null; createdAt?: Date }>,
  userId?: string,
) {
  const ownerId = userId ?? randomUUID();
  if (userId === undefined) {
    userIds.push(ownerId);
    await prisma.user.create({ data: { id: ownerId } });
  }
  await prisma.loginChallenge.createMany({
    data: rows.map(({ issuanceIpDigest, createdAt }, index) => ({
      id: randomUUID(),
      userId: ownerId,
      codeDigest: index.toString(16).padStart(64, "0"),
      issuanceIpDigest,
      attemptCount: 0,
      createdAt: createdAt ?? new Date(now.getTime() - 1_000),
      expiresAt: new Date(now.getTime() - 1),
      consumedAt: now,
    })),
  });
}

afterAll(async () => {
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

const password = "Synthetic LOGIN password 47!";
const wrongPassword = "Synthetic wrong password 48!";

async function fixture(now = nextFixtureTime()) {
  const userId = randomUUID();
  userIds.push(userId);
  const localPart = `login+${randomUUID()}`;
  const identity = { localPart, domainAscii: "example.invalid" };
  const email = `${localPart}@example.invalid`;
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
  const ip = nextTestIp();
  const service = createLoginStartService({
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
  return {
    userId,
    identity,
    email,
    now,
    mails,
    provider,
    reserveAdmission,
    service,
    passwordHash,
    ip,
  };
}

describe("first LOGIN challenge issuance (synthetic PostgreSQL)", () => {
  it("requires explicit admission before database work or email", async () => {
    const f = await fixture();
    const findCredential = vi.spyOn(prisma.userCredential, "findUnique");
    const createChallenge = vi.spyOn(prisma.loginChallenge, "create");
    const transaction = vi.spyOn(prisma, "$transaction");
    f.reserveAdmission.mockResolvedValueOnce(false);

    await expect(
      f.service.start({ email: f.email, password, ip: "127.0.0.1" }),
    ).resolves.toBeNull();
    expect(f.provider).not.toHaveBeenCalled();
    expect(findCredential).not.toHaveBeenCalled();
    expect(createChallenge).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    expect(
      await prisma.loginChallenge.count({ where: { userId: f.userId } }),
    ).toBe(0);

    f.reserveAdmission.mockRejectedValueOnce(
      new Error("Synthetic admission error"),
    );
    await expect(
      f.service.start({ email: f.email, password, ip: "127.0.0.1" }),
    ).resolves.toBeNull();
    expect(f.provider).not.toHaveBeenCalled();
    expect(findCredential).not.toHaveBeenCalled();
    expect(createChallenge).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();

    findCredential.mockRestore();
    createChallenge.mockRestore();
    transaction.mockRestore();
  });

  it("rejects a short HMAC key before creating a service", async () => {
    expect(() =>
      createLoginStartService({
        prisma,
        reserveAdmission: vi.fn(async () => true),
        provider: vi.fn(async () => "accepted" as const),
        hmacKey: randomBytes(31),
        issuanceIpKey,
        clock: () => new Date(),
      }),
    ).toThrow(RangeError);
  });

  it("rejects invalid inputs before database access", async () => {
    const f = await fixture();
    const findCredential = vi.spyOn(prisma.userCredential, "findUnique");
    const transaction = vi.spyOn(prisma, "$transaction");
    const invalidInputs = [
      { email: "not-an-email", password, ip: "127.0.0.1" },
      { email: f.email, password, ip: "not-an-ip" },
    ];

    for (const input of invalidInputs) {
      await expect(f.service.start(input)).resolves.toBeNull();
    }
    expect(f.reserveAdmission).not.toHaveBeenCalled();
    expect(findCredential).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    expect(f.provider).not.toHaveBeenCalled();

    findCredential.mockRestore();
    transaction.mockRestore();
  });

  it("keeps wrong-password and unknown-account outcomes neutral", async () => {
    const f = await fixture();
    const wrong = await f.service.start({
      email: f.email,
      password: wrongPassword,
      ip: "127.0.0.1",
    });
    const unknown = await f.service.start({
      email: `missing+${randomUUID()}@example.invalid`,
      password,
      ip: "127.0.0.1",
    });

    expect(wrong).toBeNull();
    expect(unknown).toBeNull();
    expect(f.provider).not.toHaveBeenCalled();
    expect(
      await prisma.loginChallenge.count({ where: { userId: f.userId } }),
    ).toBe(0);
  });

  it("denies issuance when the credential changes before the locked recheck", async () => {
    const f = await fixture();
    const findCredential = vi.spyOn(prisma.userCredential, "findUnique");
    findCredential.mockResolvedValueOnce({
      userId: f.userId,
      passwordHash: f.passwordHash,
    });
    const changedHash = await hashPasswordBytes(
      Buffer.from("Synthetic changed credential 49!"),
    );
    await prisma.userCredential.update({
      where: { userId: f.userId },
      data: { passwordHash: changedHash },
    });

    await expect(
      f.service.start({ email: f.email, password, ip: "127.0.0.1" }),
    ).resolves.toBeNull();
    expect(findCredential).toHaveBeenCalledTimes(1);
    expect(f.provider).not.toHaveBeenCalled();
    expect(
      await prisma.loginChallenge.count({ where: { userId: f.userId } }),
    ).toBe(0);

    findCredential.mockRestore();
  });

  it("serializes concurrent valid starts and binds completion to the returned attempt", async () => {
    const f = await fixture();
    const input = { email: f.email, password, ip: "127.0.0.1" };
    const results = await Promise.all([
      f.service.start(input),
      f.service.start(input),
    ]);

    expect(results.filter((result) => result !== null)).toHaveLength(1);
    expect(
      await prisma.loginChallenge.count({ where: { userId: f.userId } }),
    ).toBe(1);
    expect(f.provider).toHaveBeenCalledTimes(1);
    const result = results.find((value) => value !== null);
    const mail = f.mails[0]!;
    expect(result).not.toBeNull();
    const challenge = await prisma.loginChallenge.findUniqueOrThrow({
      where: { id: result!.challengeId },
    });
    expect(challenge.userId).toBe(f.userId);
    expect(challenge.expiresAt.getTime() - f.now.getTime()).toBe(600_000);
    expect(challenge.codeDigest).toBe(
      digestLoginCode(challenge.id, mail.code, hmacKey),
    );
    expect(challenge.attemptDigest).toBe(
      digestOpaqueToken(result!.attemptToken),
    );
    expect(challenge.codeDigest).not.toContain(mail.code);
    expect(challenge.attemptDigest).not.toContain(result!.attemptToken);
    expect(challenge.codeDigest).not.toContain(password);
    expect(challenge.attemptDigest).not.toContain(password);
    expect(f.passwordHash).not.toBe(password);
    expect(mail.expiresAt).toEqual(challenge.expiresAt);
    expect(mail.idempotencyKey).toBe(challenge.id);
    expect(
      await prisma.authSession.count({ where: { userId: f.userId } }),
    ).toBe(0);

    const foreign = await completeLoginAndIssueSession(
      prisma,
      challenge.id,
      generateOpaqueToken(),
      mail.code,
      hmacKey,
      null,
      f.now,
    );
    expect(foreign).toEqual({ status: "denied" });
    expect(
      await prisma.authSession.count({ where: { userId: f.userId } }),
    ).toBe(0);

    const valid = await completeLoginAndIssueSession(
      prisma,
      challenge.id,
      result!.attemptToken,
      mail.code,
      hmacKey,
      null,
      f.now,
    );
    expect(valid.status).toBe("issued");
    expect(
      await prisma.authSession.count({ where: { userId: f.userId } }),
    ).toBe(1);
  });

  it("permits a fresh challenge after the prior one expires", async () => {
    const f = await fixture();
    const first = await f.service.start({
      email: f.email,
      password,
      ip: "127.0.0.1",
    });
    expect(first).not.toBeNull();
    f.now.setTime(f.now.getTime() + 600_001);

    const second = await f.service.start({
      email: f.email,
      password,
      ip: "127.0.0.1",
    });
    expect(second).not.toBeNull();
    expect(second!.challengeId).not.toBe(first!.challengeId);
    expect(f.provider).toHaveBeenCalledTimes(2);
    expect(
      await prisma.loginChallenge.count({ where: { userId: f.userId } }),
    ).toBe(2);
  });

  it("does not issue or email when the clock is invalid", async () => {
    const f = await fixture();
    const invalidClockService = createLoginStartService({
      prisma,
      reserveAdmission: f.reserveAdmission,
      provider: f.provider,
      hmacKey,
      issuanceIpKey,
      clock: () => new Date(Number.NaN),
    });

    await expect(
      invalidClockService.start({ email: f.email, password, ip: "127.0.0.1" }),
    ).resolves.toBeNull();
    expect(f.provider).not.toHaveBeenCalled();
    expect(
      await prisma.loginChallenge.count({ where: { userId: f.userId } }),
    ).toBe(0);
  });

  it("does not replace a live challenge whose attempts are exhausted", async () => {
    const f = await fixture();
    const first = await f.service.start({
      email: f.email,
      password,
      ip: "127.0.0.1",
    });
    expect(first).not.toBeNull();
    await prisma.loginChallenge.update({
      where: { id: first!.challengeId },
      data: { attemptCount: 5, consumedAt: f.now },
    });

    const repeated = await f.service.start({
      email: f.email,
      password,
      ip: "127.0.0.1",
    });
    expect(repeated).toBeNull();
    expect(f.provider).toHaveBeenCalledTimes(1);
    expect(
      await prisma.loginChallenge.count({ where: { userId: f.userId } }),
    ).toBe(1);
  });

  it("preserves a committed challenge when the provider fails without duplicating it", async () => {
    const f = await fixture();
    f.provider.mockRejectedValueOnce(new Error("Synthetic provider failure"));

    const first = await f.service.start({
      email: f.email,
      password,
      ip: "127.0.0.1",
    });
    expect(first).not.toBeNull();
    expect(
      await prisma.loginChallenge.findUnique({
        where: { id: first!.challengeId },
      }),
    ).toMatchObject({ userId: f.userId, consumedAt: null, attemptCount: 0 });
    expect(
      await prisma.authSession.count({ where: { userId: f.userId } }),
    ).toBe(0);

    const repeated = await f.service.start({
      email: f.email,
      password,
      ip: "127.0.0.1",
    });
    expect(repeated).toBeNull();
    expect(f.provider).toHaveBeenCalledTimes(1);
    expect(
      await prisma.loginChallenge.count({ where: { userId: f.userId } }),
    ).toBe(1);
  });

  it("enforces five account issuances across different IPs in 30 minutes", async () => {
    const f = await fixture();
    await seedHistoricalIssuances(
      f.now,
      Array.from({ length: 5 }, () => ({
        issuanceIpDigest: digestLoginIssuanceIp(nextTestIp(), issuanceIpKey),
      })),
      f.userId,
    );

    await expect(
      f.service.start({ email: f.email, password, ip: f.ip }),
    ).resolves.toBeNull();
    expect(f.provider).not.toHaveBeenCalled();
    expect(
      await prisma.loginChallenge.count({ where: { userId: f.userId } }),
    ).toBe(5);
  });

  it("enforces 20 issuances per IP in 15 minutes from PostgreSQL history", async () => {
    const f = await fixture();
    const ip = nextTestIp();
    const digest = digestLoginIssuanceIp(ip, issuanceIpKey);
    await seedHistoricalIssuances(
      f.now,
      Array.from({ length: 20 }, () => ({ issuanceIpDigest: digest })),
    );

    await expect(
      f.service.start({ email: f.email, password, ip }),
    ).resolves.toBeNull();
    expect(f.provider).not.toHaveBeenCalled();
    expect(
      await prisma.loginChallenge.count({ where: { userId: f.userId } }),
    ).toBe(0);
  });

  it("enforces 60 issuances per IP in one hour", async () => {
    const f = await fixture();
    const ip = nextTestIp();
    const digest = digestLoginIssuanceIp(ip, issuanceIpKey);
    await seedHistoricalIssuances(f.now, [
      ...Array.from({ length: 19 }, () => ({
        issuanceIpDigest: digest,
        createdAt: new Date(f.now.getTime() - 1_000),
      })),
      ...Array.from({ length: 41 }, () => ({
        issuanceIpDigest: digest,
        createdAt: new Date(f.now.getTime() - 1_800_000),
      })),
    ]);

    await expect(
      f.service.start({ email: f.email, password, ip }),
    ).resolves.toBeNull();
    expect(f.provider).not.toHaveBeenCalled();
    expect(
      await prisma.loginChallenge.count({ where: { userId: f.userId } }),
    ).toBe(0);
  });

  it("allows a request when the twentieth short-window issuance is exactly at the boundary", async () => {
    const f = await fixture();
    const ip = nextTestIp();
    const digest = digestLoginIssuanceIp(ip, issuanceIpKey);
    const boundary = new Date(f.now.getTime() - 900_000);
    await seedHistoricalIssuances(f.now, [
      { issuanceIpDigest: digest, createdAt: boundary },
      ...Array.from({ length: 19 }, () => ({
        issuanceIpDigest: digest,
        createdAt: new Date(boundary.getTime() + 1),
      })),
    ]);

    const result = await f.service.start({ email: f.email, password, ip });
    expect(result).not.toBeNull();
    expect(f.provider).toHaveBeenCalledTimes(1);
  });

  it("counts historical rows without an IP digest against every IP", async () => {
    const f = await fixture();
    await seedHistoricalIssuances(
      f.now,
      Array.from({ length: 20 }, () => ({ issuanceIpDigest: null })),
    );

    await expect(
      f.service.start({ email: f.email, password, ip: nextTestIp() }),
    ).resolves.toBeNull();
    expect(f.provider).not.toHaveBeenCalled();
  });

  it("treats an IPv4-mapped IPv6 address as its equivalent IPv4 quota key", async () => {
    const f = await fixture();
    const ipv4 = "192.0.2.42";
    await seedHistoricalIssuances(
      f.now,
      Array.from({ length: 20 }, () => ({
        issuanceIpDigest: digestLoginIssuanceIp(ipv4, issuanceIpKey),
      })),
    );

    await expect(
      f.service.start({
        email: f.email,
        password,
        ip: `::ffff:${ipv4}`,
      }),
    ).resolves.toBeNull();
    expect(f.provider).not.toHaveBeenCalled();
  });

  it("serializes the last IP issuance slot across two accounts", async () => {
    const now = nextFixtureTime();
    const first = await fixture(now);
    const second = await fixture(now);
    const ip = nextTestIp();
    const digest = digestLoginIssuanceIp(ip, issuanceIpKey);
    await seedHistoricalIssuances(
      first.now,
      Array.from({ length: 19 }, () => ({ issuanceIpDigest: digest })),
    );

    const results = await Promise.all([
      first.service.start({ email: first.email, password, ip }),
      second.service.start({ email: second.email, password, ip }),
    ]);
    expect(results.filter((result) => result !== null)).toHaveLength(1);
    expect(
      first.provider.mock.calls.length + second.provider.mock.calls.length,
    ).toBe(1);
    expect(
      await prisma.loginChallenge.count({
        where: { userId: { in: [first.userId, second.userId] } },
      }),
    ).toBe(1);
  });
});
