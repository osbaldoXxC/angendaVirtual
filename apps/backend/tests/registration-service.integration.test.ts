import { createHash, randomBytes, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it, vi } from "vitest";
import { normalizeEmailIdentity } from "../src/email-identity.js";
import { verifyPasswordBytes } from "../src/password-hash.js";
import {
  createRegistrationService,
  type RegistrationServiceDependencies,
} from "../src/registration-service.js";
import type { RegistrationVerificationMail } from "../src/registration-resend-request.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1")
  throw new Error("Synthetic database consent required");
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test")
  throw new Error("Only isolated local agenda_test database is allowed");
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const locals: string[] = [];
const ip = "127.0.0.1";
afterAll(async () => {
  const credentials = await prisma.userCredential.findMany({
    where: { localPart: { in: locals } },
  });
  const userIds = credentials.map((credential) => credential.userId);
  await prisma.userCredential.deleteMany({
    where: { userId: { in: userIds } },
  });
  await prisma.calendar.deleteMany({ where: { ownerId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.registrationResendEvent.deleteMany({
    where: { localPart: { in: locals } },
  });
  await prisma.registrationResendQuota.deleteMany({
    where: { localPart: { in: locals } },
  });
  await prisma.registrationReservation.deleteMany({
    where: { localPart: { in: locals } },
  });
  await prisma.$disconnect();
});
function fixture() {
  const localPart = `Synthetic+${randomUUID()}`;
  locals.push(localPart, localPart.toLowerCase());
  const identity = { localPart, domainAscii: "xn--bcher-kva.invalid" };
  const email = `${localPart}@BÜCHER.invalid`;
  let now = new Date();
  const mails: RegistrationVerificationMail[] = [];
  const provider = vi.fn(
    async (mail: RegistrationVerificationMail): Promise<"accepted"> => {
      mails.push(mail);
      return "accepted";
    },
  );
  const reader = vi.fn(async () => `${"A".repeat(35)}:1`);
  const deps = {
    prisma,
    parseEmail: (value: string) => {
      const parts = value.split("@");
      const result = normalizeEmailIdentity(parts[0]!, parts[1]!);
      if (!result) throw new TypeError("Invalid synthetic identity");
      return result;
    },
    provider,
    readVerifiedRange: reader,
    hmacKey: randomBytes(32),
    clock: () => now,
    admit: async ({ ip: requestIp }) => requestIp === ip,
  } satisfies RegistrationServiceDependencies;
  return {
    identity,
    email,
    mails,
    provider,
    reader,
    deps,
    service: createRegistrationService(deps),
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}
const password = "Synthetic titular password 47!";
describe("secure registration service (synthetic PostgreSQL)", () => {
  it("reserves no password; only the verifier selects the credential, calendar, no session", async () => {
    const f = fixture();
    await f.service.register({ ip, email: f.email });
    await f.service.register({
      ip,
      email: f.email.replace("BÜCHER", "XN--BCHER-KVA"),
    });
    expect(f.mails).toHaveLength(1);
    expect(await prisma.userCredential.count({ where: f.identity })).toBe(0);
    expect(
      await f.service.verify({
        ip,
        email: f.email,
        code: f.mails[0]!.code,
        password,
      }),
    ).toBe(true);
    const credential = await prisma.userCredential.findUniqueOrThrow({
      where: { localPart_domainAscii: f.identity },
    });
    expect(
      await verifyPasswordBytes(Buffer.from(password), credential.passwordHash),
    ).toBe(true);
    expect(
      await verifyPasswordBytes(
        Buffer.from("Third party password 78!"),
        credential.passwordHash,
      ),
    ).toBe(false);
    expect(
      await prisma.calendar.count({ where: { ownerId: credential.userId } }),
    ).toBe(1);
    expect(
      await prisma.authSession.count({ where: { userId: credential.userId } }),
    ).toBe(0);
    expect(
      await prisma.loginChallenge.count({
        where: { userId: credential.userId },
      }),
    ).toBe(0);
    const readReservation = () =>
      prisma.registrationReservation.findUniqueOrThrow({
        where: { localPart_domainAscii: f.identity },
      });
    const consumed = await readReservation();
    expect(consumed.consumedAt).toBeInstanceOf(Date);
    expect(
      await f.service.verify({
        ip,
        email: f.email,
        code: f.mails[0]!.code,
        password,
      }),
    ).toBe(false);
    expect(await readReservation()).toEqual(consumed);
    f.advance(86400001);
    await f.service.register({ ip, email: f.email });
    await f.service.resend({ ip, email: f.email });
    expect(f.mails).toHaveLength(1);
    expect(
      (
        await prisma.userCredential.findUniqueOrThrow({
          where: { userId: credential.userId },
        })
      ).passwordHash,
    ).toBe(credential.passwordHash);
  });
  it("preserves exact local-part case and database C uniqueness", async () => {
    const f = fixture();
    await f.service.register({ ip, email: f.email });
    await f.service.register({
      ip,
      email: f.email.replace(
        f.identity.localPart,
        f.identity.localPart.toLowerCase(),
      ),
    });
    expect(f.mails).toHaveLength(2);
    expect(
      await f.service.verify({
        ip,
        email: f.email,
        code: f.mails[0]!.code,
        password,
      }),
    ).toBe(true);
    const credential = await prisma.userCredential.findUniqueOrThrow({
      where: { localPart_domainAscii: f.identity },
    });
    await expect(
      prisma.userCredential.create({
        data: { ...credential, userId: randomUUID() },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
  });
  it("never invokes corpus or KDF for malformed, missing, incorrect or expired codes", async () => {
    const f = fixture();
    expect(
      await f.service.verify({ ip, email: f.email, code: "bad", password }),
    ).toBe(false);
    expect(
      await f.service.verify({
        ip,
        email: f.email,
        code: "ABCDEFGH",
        password,
      }),
    ).toBe(false);
    await f.service.register({ ip, email: f.email });
    const invalid = f.mails[0]!.code === "ABCDEFGH" ? "BCDEFGHJ" : "ABCDEFGH";
    expect(
      await f.service.verify({ ip, email: f.email, code: invalid, password }),
    ).toBe(false);
    const readReservation = () =>
      prisma.registrationReservation.findUniqueOrThrow({
        where: { localPart_domainAscii: f.identity },
      });
    const beforeExpiry = await readReservation();
    expect(beforeExpiry).toMatchObject({
      attemptCount: 1,
      consumedAt: null,
    });
    expect(
      beforeExpiry.codeExpiresAt.getTime() - beforeExpiry.createdAt.getTime(),
    ).toBe(86_400_000);
    f.advance(86_400_000);
    expect(
      await f.service.verify({
        ip,
        email: f.email,
        code: f.mails[0]!.code,
        password,
      }),
    ).toBe(false);
    expect(await readReservation()).toEqual(beforeExpiry);
    expect(f.reader).not.toHaveBeenCalled();
  });
  it.each(["unavailable", "compromised", "policy", "expired-during-kdf"])(
    "rolls back consumption and account for %s",
    async (failure) => {
      const f = fixture();
      await f.service.register({ ip, email: f.email });
      if (failure === "unavailable")
        f.reader.mockRejectedValueOnce(new Error("Unavailable local snapshot"));
      if (failure === "compromised")
        f.reader.mockResolvedValueOnce(
          `${createHash("sha1").update(password).digest("hex").toUpperCase().slice(5)}:1`,
        );
      if (failure === "expired-during-kdf")
        f.reader.mockImplementationOnce(async () => {
          f.advance(86400000);
          return `${"A".repeat(35)}:1`;
        });
      const verification = f.service.verify({
        ip,
        email: f.email,
        code: f.mails[0]!.code,
        password: failure === "policy" ? "short" : password,
      });
      if (failure === "compromised" || failure === "expired-during-kdf") {
        await expect(verification).resolves.toBe(false);
      } else {
        await expect(verification).rejects.toThrow();
      }
      expect(await prisma.userCredential.count({ where: f.identity })).toBe(0);
      const challenge = await prisma.registrationReservation.findUniqueOrThrow({
        where: { localPart_domainAscii: f.identity },
      });
      expect(challenge.consumedAt).toBeNull();
      expect(challenge.attemptCount).toBe(0);
      if (failure !== "expired-during-kdf")
        expect(
          await f.service.verify({
            ip,
            email: f.email,
            code: f.mails[0]!.code,
            password,
          }),
        ).toBe(true);
    },
  );
  it("serializes concurrent verification to exactly one account and one credential", async () => {
    const f = fixture();
    await f.service.register({ ip, email: f.email });
    const input = { ip, email: f.email, code: f.mails[0]!.code, password };
    expect(
      (
        await Promise.all([f.service.verify(input), f.service.verify(input)])
      ).sort(),
    ).toEqual([false, true]);
    expect(f.reader).toHaveBeenCalledTimes(1);
    expect(await prisma.userCredential.count({ where: f.identity })).toBe(1);
  });
  it("routes resend through existing quota and invalidates the old code", async () => {
    const f = fixture();
    await f.service.register({ ip, email: f.email });
    await f.service.resend({ ip, email: f.email });
    expect(f.mails).toHaveLength(1);
    f.advance(120000);
    await f.service.resend({ ip, email: f.email });
    expect(f.mails).toHaveLength(2);
    expect(
      await f.service.verify({
        ip,
        email: f.email,
        code: f.mails[0]!.code,
        password,
      }),
    ).toBe(false);
    expect(
      await prisma.registrationReservation.findUniqueOrThrow({
        where: { localPart_domainAscii: f.identity },
      }),
    ).toMatchObject({ attemptCount: 1, consumedAt: null });
    expect(
      await f.service.verify({
        ip,
        email: f.email,
        code: f.mails[1]!.code,
        password,
      }),
    ).toBe(true);
  });
  it("keeps provider failure neutral and requires a valid secret at composition", async () => {
    const f = fixture();
    expect(() =>
      createRegistrationService({ ...f.deps, hmacKey: new Uint8Array(31) }),
    ).toThrow();
    f.provider.mockRejectedValueOnce(
      new Error("Synthetic provider unavailable"),
    );
    await expect(
      f.service.register({ ip, email: f.email }),
    ).resolves.toBeUndefined();
    expect(await prisma.userCredential.count({ where: f.identity })).toBe(0);
  });

  it("rechecks existing credentials under reservation lock after a stale account lookup", async () => {
    const f = fixture();
    await f.service.register({ ip, email: f.email });
    expect(
      await f.service.verify({
        ip,
        email: f.email,
        code: f.mails[0]!.code,
        password,
      }),
    ).toBe(true);
    const original = await prisma.registrationReservation.findUniqueOrThrow({
      where: { localPart_domainAscii: f.identity },
    });
    f.advance(86400001);
    const staleLookup = vi
      .spyOn(prisma.userCredential, "findUnique")
      .mockResolvedValueOnce(null);
    try {
      await f.service.register({ ip, email: f.email });
    } finally {
      staleLookup.mockRestore();
    }
    expect(f.mails).toHaveLength(1);
    const current = await prisma.registrationReservation.findUniqueOrThrow({
      where: { localPart_domainAscii: f.identity },
    });
    expect(current.id).toBe(original.id);
    expect(current.consumedAt).toEqual(original.consumedAt);
  });

  it("rolls back user, calendar and consumption when credential INSERT fails", async () => {
    const f = fixture();
    const failingIdentity = {
      ...f.identity,
      localPart: `Rollback+${randomUUID()}`,
    };
    locals.push(failingIdentity.localPart);
    const email = `${failingIdentity.localPart}@xn--bcher-kva.invalid`;
    await f.service.register({ ip, email });
    await prisma.$executeRawUnsafe(`CREATE FUNCTION synthetic_reject_registration_credential() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.local_part LIKE 'Rollback+%' THEN
          RAISE EXCEPTION 'synthetic-credential-rejection:%', NEW.user_id;
        END IF;
        RETURN NEW;
      END; $$`);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER synthetic_reject_registration_credential BEFORE INSERT ON user_credentials
      FOR EACH ROW EXECUTE FUNCTION synthetic_reject_registration_credential()`);
    let failedUserId: string | undefined;
    try {
      await f.service.verify({ ip, email, code: f.mails[0]!.code, password });
      throw new Error("Expected synthetic credential insertion rejection");
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      failedUserId = /synthetic-credential-rejection:([0-9a-f-]{36})/.exec(
        message,
      )?.[1];
      expect(failedUserId).toBeDefined();
    } finally {
      await prisma.$executeRawUnsafe(
        "DROP TRIGGER synthetic_reject_registration_credential ON user_credentials",
      );
      await prisma.$executeRawUnsafe(
        "DROP FUNCTION synthetic_reject_registration_credential()",
      );
    }
    expect(await prisma.user.count({ where: { id: failedUserId! } })).toBe(0);
    expect(
      await prisma.calendar.count({ where: { ownerId: failedUserId! } }),
    ).toBe(0);
    expect(await prisma.userCredential.count({ where: failingIdentity })).toBe(
      0,
    );
    expect(
      (
        await prisma.registrationReservation.findUniqueOrThrow({
          where: { localPart_domainAscii: failingIdentity },
        })
      ).consumedAt,
    ).toBeNull();
    expect(
      await f.service.verify({ ip, email, code: f.mails[0]!.code, password }),
    ).toBe(true);
  });
});
