import { randomBytes, randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it, vi } from "vitest";
import { completeLoginAndIssueSession } from "../src/complete-login.js";
import { createLoginHttpApp } from "../src/login-http.js";
import { createLoginResendService } from "../src/login-resend.js";
import { createLoginStartService } from "../src/login-start.js";
import { hashPasswordBytes } from "../src/password-hash.js";

import { createRegistrationHttpApp } from "../src/registration-http.js";
const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1")
  throw new Error("Synthetic database consent and DATABASE_URL are required");
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test")
  throw new Error("Integration tests require isolated local agenda_test");
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const hmacKey = randomBytes(32);
const userIds: string[] = [];
const password = "Synthetic LOGIN password 93!";
const webOrigin = "https://agenda.example.invalid";

afterAll(async () => {
  await prisma.loginResendEvent.deleteMany({
    where: { challenge: { userId: { in: userIds } } },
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
});

async function fixture(channel: "web" | "mobile" = "web") {
  const userId = randomUUID();
  userIds.push(userId);
  const identity = {
    localPart: `http-login+${randomUUID()}`,
    domainAscii: "example.invalid",
  };
  const email = `${identity.localPart}@${identity.domainAscii}`;
  let now = new Date("2026-04-05T06:07:08.000Z");
  const mails: Array<{ code: string }> = [];
  const provider = vi.fn(async (mail: { code: string }) => {
    mails.push(mail);
    return "accepted" as const;
  });
  const start = createLoginStartService({
    prisma,
    reserveAdmission: vi.fn(async () => true),
    provider,
    hmacKey,
    clock: () => new Date(now),
    ...{ issuanceIpKey: randomBytes(32) },
  });
  const resend = createLoginResendService({
    prisma,
    provider,
    hmacKey,
    clock: () => new Date(now),
    admit: vi.fn(async () => true),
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
  const app = createLoginHttpApp({
    start: start.start,
    resend: resend.resend,
    complete: (input) =>
      completeLoginAndIssueSession(
        prisma,
        input.challengeId,
        input.attemptToken,
        input.code,
        hmacKey,
        input.selectedSessionId,
        () => new Date(now),
        input.device,
      ),
    channel:
      channel === "web"
        ? { kind: "web", origin: webOrigin }
        : { kind: "mobile" },
  });
  return {
    app,
    userId,
    email,
    mails,
    provider,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}

async function withServer<T>(
  app: ReturnType<typeof createLoginHttpApp>,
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

const webPost = (base: string, route: string, body: unknown, headers = {}) =>
  fetch(`${base}/${route}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Origin: webOrigin,
      "X-Agenda-CSRF": "1",
      ...headers,
    },
    body: JSON.stringify(body),
  });
function mobilePost(
  base: string,
  route: string,
  body: unknown,
  headers: Record<string, string> = {},
) {
  const target = new URL(`${base}/${route}`);
  return new Promise<{
    status: number | undefined;
    headers: Headers;
    json: () => Promise<unknown>;
  }>((resolve, reject) => {
    const request = httpRequest(
      target,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...headers,
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () => {
          const responseHeaders = new Headers();
          for (const [name, value] of Object.entries(response.headers)) {
            if (Array.isArray(value)) {
              for (const entry of value) responseHeaders.append(name, entry);
            } else if (value !== undefined) {
              responseHeaders.set(name, value);
            }
          }
          const text = Buffer.concat(chunks).toString("utf8");
          resolve({
            status: response.statusCode,
            headers: responseHeaders,
            json: async () => JSON.parse(text),
          });
        });
      },
    );
    request.on("error", reject);
    request.end(JSON.stringify(body));
  });
}

const opt = { "X-Agenda-Remember": "1" };
function cookie(r: Response) {
  const entry = r.headers
    .getSetCookie()
    .find((x) => x.startsWith("__Host-agenda_verified="));
  expect(entry).toMatch(/HttpOnly; Secure; SameSite=Strict/);
  return entry!.split(";")[0]!;
}
describe("Verified installation", () => {
  it("requires password, rotates proof and respects session selection", async () => {
    const f = await fixture();
    await withServer(f.app, async (base) => {
      const credentials = { email: f.email, password };
      const first = await webPost(base, "login", credentials, opt);
      expect(first.status).toBe(202);
      const verified = await webPost(
        base,
        "login/verify",
        { ...(await first.json()), code: f.mails[0]!.code },
        opt,
      );
      expect(verified.status).toBe(204);
      const original = cookie(verified);
      const bad = await webPost(
        base,
        "login",
        { ...credentials, password: "Synthetic invalid LOGIN password 93!" },
        { ...opt, Cookie: original },
      );
      expect(bad.status).toBe(202);
      expect(bad.headers.has("set-cookie")).toBe(false);
      let proof = original;
      for (let i = 0; i < 4; i++) {
        const next = await webPost(base, "login", credentials, {
          ...opt,
          Cookie: proof,
        });
        expect(next.status).toBe(204);
        expect(cookie(next)).not.toBe(proof);
        proof = cookie(next);
      }
      const full = await webPost(base, "login", credentials, {
        ...opt,
        Cookie: proof,
      });
      expect(full.status).toBe(409);
      const { sessions } = await full.json();
      expect(sessions).toHaveLength(5);
      const next = await webPost(
        base,
        "login",
        { ...credentials, selectedSessionId: sessions[0].id },
        { ...opt, Cookie: proof },
      );
      expect(next.status).toBe(204);
      expect(f.mails).toHaveLength(1);
      expect(
        (
          await webPost(base, "login", credentials, {
            ...opt,
            Cookie: original,
          })
        ).status,
      ).toBe(202);
      expect(f.mails).toHaveLength(2);
      await prisma.userCredential.update({
        where: { userId: f.userId },
        data: { passwordHash: await hashPasswordBytes(Buffer.from(password)) },
      });
      expect(
        await prisma.verifiedDevice.count({ where: { userId: f.userId } }),
      ).toBe(0);
    });
  }, 30000);
  it("issues a mobile proof after OTP and expires it", async () => {
    const f = await fixture("mobile");
    await withServer(f.app, async (base) => {
      const credentials = { email: f.email, password };
      const first = await mobilePost(base, "login", credentials, opt);
      const verified = await mobilePost(
        base,
        "login/verify",
        { ...((await first.json()) as object), code: f.mails[0]!.code },
        opt,
      );
      expect(verified.status).toBe(200);
      const token = verified.headers.get("x-agenda-device");
      expect(token).toBeTruthy();
      const next = await mobilePost(base, "login", credentials, {
        ...opt,
        "X-Agenda-Device": token!,
      });
      expect(next.status).toBe(200);
      expect(f.mails).toHaveLength(1);
      f.advance(366 * 86400000);
      expect(
        (
          await mobilePost(base, "login", credentials, {
            ...opt,
            "X-Agenda-Device": next.headers.get("x-agenda-device")!,
          })
        ).status,
      ).toBe(202);
      expect(f.mails).toHaveLength(2);
    });
  }, 20000);
});

it("recognizes the registration browser on its very first password login", async () => {
  const localPart = "signup-" + randomUUID();
  const email = localPart + "@example.invalid";
  const f = await fixture();
  const mails: string[] = [];
  const app = createRegistrationHttpApp({
    prisma,
    channel: { kind: "web", origin: webOrigin },
    admit: async () => true,
    provider: async (mail) => {
      mails.push(mail.code);
      return "accepted" as const;
    },
    readVerifiedRange: async () => "A".repeat(35) + ":1",
    hmacKey: randomBytes(32),
    clock: () => new Date("2026-04-05T06:07:08.000Z"),
  });
  try {
    await withServer(app, async (base) => {
      expect((await webPost(base, "register", { email })).status).toBe(202);
      const result = await webPost(
        base,
        "email/verify",
        { email, password, code: mails[0] },
        opt,
      );
      expect(result.status).toBe(204);
      expect(result.headers.getSetCookie()).toHaveLength(1);
      const proof = cookie(result);
      await withServer(f.app, async (loginBase) => {
        expect(
          (
            await webPost(
              loginBase,
              "login",
              { email, password },
              { ...opt, Cookie: proof },
            )
          ).status,
        ).toBe(204);
        expect(f.mails).toHaveLength(0);
        expect(
          (await webPost(loginBase, "login", { email, password }, opt)).status,
        ).toBe(202);
        expect(f.mails).toHaveLength(1);
      });
    });
  } finally {
    const row = await prisma.userCredential.findFirst({ where: { localPart } });
    if (row) userIds.push(row.userId);
    await prisma.registrationResendEvent.deleteMany({ where: { localPart } });
    await prisma.registrationResendQuota.deleteMany({ where: { localPart } });
    await prisma.registrationReservation.deleteMany({ where: { localPart } });
  }
}, 20000);

it("keeps device recognition scoped to the verified account and channel", async () => {
  const owner = await fixture();
  const other = await fixture();
  const mobile = await fixture("mobile");
  await withServer(owner.app, async (base) => {
    const login = { email: owner.email, password };
    const first = await webPost(base, "login", login, opt);
    expect(first.status).toBe(202);
    const verified = await webPost(
      base,
      "login/verify",
      { ...(await first.json()), code: owner.mails[0]!.code },
      opt,
    );
    expect(verified.status).toBe(204);
    const proof = cookie(verified);
    await withServer(other.app, async (second) => {
      const response = await webPost(
        second,
        "login",
        { email: other.email, password },
        { ...opt, Cookie: proof },
      );
      expect(response.status).toBe(202);
      expect(response.headers.has("set-cookie")).toBe(false);
      expect(other.mails).toHaveLength(1);
      expect(
        await prisma.authSession.count({ where: { userId: other.userId } }),
      ).toBe(0);
    });
    await withServer(mobile.app, async (native) => {
      const response = await mobilePost(native, "login", login, {
        ...opt,
        "X-Agenda-Device": proof.split("=")[1]!,
      });
      expect(response.status).toBe(202);
      expect(response.headers.has("X-Agenda-Device")).toBe(false);
      expect(mobile.mails).toHaveLength(1);
    });
    expect(
      await prisma.authSession.count({ where: { userId: owner.userId } }),
    ).toBe(1);
    expect(
      (await webPost(base, "login", login, { ...opt, Cookie: proof })).status,
    ).toBe(204);
  });
}, 20000);
