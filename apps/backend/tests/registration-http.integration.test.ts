import { createHash, randomBytes, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createRegistrationHttpApp } from "../src/registration-http.js";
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

const password = "Synthetic titular password 47!";
const origin = "https://agenda.example.invalid";
function fixture(readVerifiedRange = vi.fn(async () => `${"A".repeat(35)}:1`)) {
  const localPart = `Http+${randomUUID()}`;
  locals.push(localPart, localPart.toLowerCase());
  const email = `${localPart}@BÜCHER.invalid`;
  const identity = { localPart, domainAscii: "xn--bcher-kva.invalid" };
  const mails: RegistrationVerificationMail[] = [];
  const provider = vi.fn(
    async (mail: RegistrationVerificationMail): Promise<"accepted"> => {
      mails.push(mail);
      return "accepted";
    },
  );
  let now = new Date();
  const app = createRegistrationHttpApp({
    prisma,
    channel: { kind: "web", origin },
    admit: async ({ ip }) => ip === "127.0.0.1",
    provider,
    readVerifiedRange,
    hmacKey: randomBytes(32),
    clock: () => new Date(now),
  });
  return {
    app,
    email,
    identity,
    mails,
    provider,
    reader: readVerifiedRange,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}

async function withServer<T>(
  app: ReturnType<typeof createRegistrationHttpApp>,
  run: (base: string) => Promise<T>,
) {
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing loopback address");
    return await run(`http://127.0.0.1:${address.port}/api/v1/auth`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

const post = (base: string, route: string, body: unknown) =>
  fetch(`${base}/${route}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin,
      "x-agenda-csrf": "1",
    },
    body: JSON.stringify(body),
  });

describe("registration HTTP over synthetic PostgreSQL", () => {
  it("rejects prior bodies, reserves neutrally once across IDNA spellings, and verifies without a session", async () => {
    const f = fixture();
    await withServer(f.app, async (base) => {
      for (const body of [
        { email: f.email, password },
        { email: f.email, code: "ABCDEFGH" },
        { email: f.email, extra: true },
      ])
        expect((await post(base, "register", body)).status).toBe(400);
      expect((await post(base, "register", { email: f.email })).status).toBe(
        202,
      );
      expect(
        (
          await post(base, "register", {
            email: f.email.replace("BÜCHER", "XN--BCHER-KVA"),
          })
        ).status,
      ).toBe(202);
      expect(f.mails).toHaveLength(1);
      const oldChallenge = f.mails[0]!.code;
      f.advance(120_000);
      expect(
        (await post(base, "email/resend", { email: f.email })).status,
      ).toBe(202);
      expect(f.mails).toHaveLength(2);
      const challenge = f.mails[1]!.code;
      expect(challenge).not.toBe(oldChallenge);
      expect(
        (
          await post(base, "email/verify", {
            email: f.email,
            code: oldChallenge,
            password,
          })
        ).status,
      ).toBe(400);
      const readReservation = () =>
        prisma.registrationReservation.findUniqueOrThrow({
          where: { localPart_domainAscii: f.identity },
        });
      expect(await readReservation()).toMatchObject({
        attemptCount: 1,
        consumedAt: null,
      });
      const response = await post(base, "email/verify", {
        email: f.email,
        code: challenge,
        password,
      });
      expect(response.status).toBe(204);
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(await prisma.userCredential.count({ where: f.identity })).toBe(1);
      const credential = await prisma.userCredential.findUniqueOrThrow({
        where: { localPart_domainAscii: f.identity },
      });
      expect(
        await prisma.calendar.count({ where: { ownerId: credential.userId } }),
      ).toBe(1);
      expect(
        await prisma.authSession.count({
          where: { userId: credential.userId },
        }),
      ).toBe(0);
      expect(
        await prisma.loginChallenge.count({
          where: { userId: credential.userId },
        }),
      ).toBe(0);
      const consumed = await readReservation();
      expect(consumed.consumedAt).toBeInstanceOf(Date);
      expect(
        (
          await post(base, "email/verify", {
            email: f.email,
            code: challenge,
            password,
          })
        ).status,
      ).toBe(400);
      expect(await readReservation()).toEqual(consumed);
    });
  });

  it.each(["compromised", "reader down"])(
    "returns a neutral failure and rolls back for %s, then permits retry",
    async (failure) => {
      const reader = vi.fn(async () => `${"A".repeat(35)}:1`);
      if (failure === "compromised") {
        const suffix = createHash("sha1")
          .update(password)
          .digest("hex")
          .slice(5)
          .toUpperCase();
        reader.mockResolvedValueOnce(`${suffix}:1`);
      } else
        reader.mockRejectedValueOnce(new Error("Synthetic corpus unavailable"));
      const f = fixture(reader);
      await withServer(f.app, async (base) => {
        expect((await post(base, "register", { email: f.email })).status).toBe(
          202,
        );
        const body = { email: f.email, code: f.mails[0]!.code, password };
        expect((await post(base, "email/verify", body)).status).toBe(
          failure === "compromised" ? 400 : 503,
        );
        expect(await prisma.userCredential.count({ where: f.identity })).toBe(
          0,
        );
        const reservation =
          await prisma.registrationReservation.findUniqueOrThrow({
            where: { localPart_domainAscii: f.identity },
          });
        expect(reservation.consumedAt).toBeNull();
        expect((await post(base, "email/verify", body)).status).toBe(204);
        expect(await prisma.userCredential.count({ where: f.identity })).toBe(
          1,
        );
      });
    },
  );

  it("sets no-store and emits no cookies on valid and malformed requests", async () => {
    const f = fixture();
    await withServer(f.app, async (base) => {
      for (const response of [
        await post(base, "register", { email: "bad" }),
        await post(base, "register", { email: f.email }),
      ]) {
        expect(response.headers.get("cache-control")).toContain("no-store");
        expect(response.headers.get("set-cookie")).toBeNull();
      }
    });
  });
});
