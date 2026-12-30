import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import express from "express";
import { expect, it } from "vitest";
import { withSyntheticCustody } from "./collaboration-custody-fixture.js";
import { createRecoveryRouter } from "../src/recovery-http.js";
import { createEmailPasswordReset } from "../src/email-password-reset.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
import { registerDevice } from "../src/trusted-device.js";
import {
  hashPasswordBytes,
  verifyPasswordBytes,
} from "../src/password-hash.js";

it.runIf(process.env.AGENDA_TEST_PREPARED === "1")(
  "rotates reset codes, limits attempts, expires challenges and revokes previous access atomically",
  async () => {
    await withSyntheticCustody(async (prisma) => {
      let time = Date.now();
      const clock = () => new Date(time),
        userId = randomUUID(),
        localPart = "qa" + randomUUID().slice(0, 8),
        email = localPart + "@example.test",
        password = "Synthetic-" + randomUUID();
      const passwordHash = await hashPasswordBytes(Buffer.from(randomUUID()));
      const session = await prisma.$transaction(async (tx) => {
        await tx.user.create({
          data: { id: userId, calendar: { create: { id: randomUUID() } } },
        });
        await tx.userCredential.create({
          data: {
            userId,
            localPart,
            domainAscii: "example.test",
            passwordHash,
            verifiedAt: clock(),
          },
        });
        await registerDevice(
          tx,
          userId,
          { channel: "web", token: randomBytes(32).toString("base64url") },
          clock(),
        );
        const result = await issueAuthenticatedSession(
          tx,
          userId,
          null,
          clock(),
        );
        if (result.status !== "issued") throw Error();
        return result;
      });
      const sent: string[] = [];
      const emailReset = createEmailPasswordReset({
        prisma,
        clock,
        hmacKey: randomBytes(32),
        admit: async () => true,
        readVerifiedRange: async () => "0".repeat(35) + ":1",
        provider: async (m) => {
          sent.push(m.code);
          return "accepted";
        },
      });
      const origin = "https://agenda-fixture.test";
      const server = express()
        .use(
          createRecoveryRouter({
            prisma,
            clock,
            channel: { kind: "web", origin },
            emailReset,
          }),
        )
        .listen(0, "127.0.0.1");
      try {
        await once(server, "listening");
        const address = server.address();
        if (!address || typeof address === "string") throw Error();
        const post = async (action: string, body: object) =>
          (
            await fetch(
              "http://127.0.0.1:" + address.port + "/password/reset/" + action,
              {
                method: "POST",
                body: JSON.stringify(body),
                headers: {
                  Origin: origin,
                  "X-Agenda-CSRF": "1",
                  "Content-Type": "application/json",
                },
              },
            )
          ).status;
        const start = () => post("start", { email }),
          confirm = (code: string) =>
            post("confirm", { email, code, password });
        expect(await post("start", { email: "missing" + email })).toBe(202);
        expect(sent).toHaveLength(0);
        expect(await start()).toBe(202);
        await start();
        expect(sent).toHaveLength(1);
        time += 121000;
        await start();
        expect(sent).toHaveLength(2);
        const first = sent[0]!,
          second = sent[1]!;
        for (let i = 0; i < 5; i++) expect(await confirm(first)).toBe(403);
        expect(await confirm(second)).toBe(403);
        time += 601000;
        await start();
        time += 601000;
        expect(await confirm(sent[2]!)).toBe(403);
        await start();
        const valid = sent[3]!;
        expect(await confirm(valid)).toBe(204);
        expect(await confirm(valid)).toBe(403);
        const updated = await prisma.userCredential.findUniqueOrThrow({
          where: { userId },
        });
        expect(
          await verifyPasswordBytes(
            Buffer.from(password),
            updated.passwordHash,
          ),
        ).toBe(true);
        expect(await prisma.verifiedDevice.count({ where: { userId } })).toBe(
          0,
        );
        expect(
          await prisma.$queryRaw`SELECT id FROM auth_sessions WHERE id=${session.sessionId}::uuid AND revoked_at IS NULL`,
        ).toEqual([]);
      } finally {
        server.close();
      }
    });
  },
  30000,
);
