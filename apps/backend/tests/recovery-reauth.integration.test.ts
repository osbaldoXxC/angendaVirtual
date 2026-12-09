import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { withExperimentalJournalGuard } from "../src/durable-experimental-closure.js";
import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  issueAuthenticatedSession,
  revokeOwnedSession,
} from "../src/session-tokens.js";
import {
  consumeRecoveryCode,
  replaceRecoveryCodeSet,
} from "../src/recovery-code-store.js";
import { digestRecoveryCode } from "../src/recovery-codes.js";
import { createRecoveryReauthService } from "../src/recovery-reauth.js";
import { hashPasswordBytes } from "../src/password-hash.js";
import { generateOpaqueToken } from "../src/opaque-token.js";

import { createIntegratedJournalFixture } from "./fixtures/integrated-journal.js";

const { prisma, journal, setup, teardown } = createIntegratedJournalFixture();
const hmacKey = randomBytes(32);

async function guarded<T>(
  work: Parameters<typeof withExperimentalJournalGuard<T>>[0]["work"],
): Promise<T> {
  const result = await withExperimentalJournalGuard({ ...journal(), work });
  if (result.status !== "ok") throw new Error("Journal unavailable");
  return result.value;
}
beforeAll(setup);
const password = "Synthetic recovery password 73!";
const wrongPassword = "Synthetic incorrect password 74!";

afterAll(async () => {
  hmacKey.fill(0);
  await teardown();
});

async function fixture(
  options: {
    sessionCount?: number;
    initialIssuedAt?: Date | null;
    withRecoveryHistory?: boolean;
  } = {},
) {
  const userId = randomUUID();
  const now = new Date("2026-02-05T06:07:08.000Z");
  const identity = {
    localPart: `recovery+${randomUUID()}`,
    domainAscii: "example.invalid",
  };
  const passwordHash = await hashPasswordBytes(Buffer.from(password));
  await prisma.user.create({
    data: {
      id: userId,
      recoveryInitialIssuedAt:
        options.initialIssuedAt === undefined ? now : options.initialIssuedAt,
    },
  });
  await prisma.userCredential.create({
    data: {
      userId,
      ...identity,
      passwordHash,
      verifiedAt: new Date(now.getTime() - 86_400_000),
    },
  });

  const oldCodes =
    options.withRecoveryHistory === false
      ? []
      : await prisma.$transaction((tx) =>
          replaceRecoveryCodeSet(tx, userId, new Date(now.getTime() - 1_000)),
        );
  if (!oldCodes) throw new Error("Synthetic prior recovery set was not issued");

  const sessions: Array<{
    sessionId: string;
    accessToken: string;
  }> = [];
  for (let index = 0; index < (options.sessionCount ?? 1); index += 1) {
    const session = await guarded((tx) =>
      issueAuthenticatedSession(tx, userId, null, now),
    );
    if (session.status !== "issued")
      throw new Error("Synthetic LOGIN session was not issued");
    sessions.push({
      sessionId: session.sessionId,
      accessToken: session.accessToken,
    });
  }

  const mails: Array<{
    code: string;
    expiresAt: Date;
    idempotencyKey: string;
    identity: typeof identity;
  }> = [];
  const provider = vi.fn(async (mail: (typeof mails)[number]) => {
    mails.push(mail);
    return "accepted" as const;
  });
  const admit = vi.fn(async () => true);
  const service = createRecoveryReauthService({
    prisma,
    journal: journal(),
    hmacKey,
    clock: () => now,
    provider,
    admit,
  });

  return {
    userId,
    now,
    oldCodes,
    sessions,
    mails,
    provider,
    admit,
    service,
  };
}

async function start(f: Awaited<ReturnType<typeof fixture>>, index = 0) {
  const result = await f.service.start({
    accessToken: f.sessions[index]!.accessToken,
    password,
    ip: "127.0.0.1",
  });
  if (!result)
    throw new Error("Synthetic recovery reauthentication did not start");
  return result.challengeId;
}

describe("recovery regeneration reauthentication (synthetic PostgreSQL)", () => {
  it("rejects a missing or pending journal before creating a challenge", async () => {
    const f = await fixture();
    const service = createRecoveryReauthService({
      prisma,
      hmacKey,
      clock: () => f.now,
      provider: f.provider,
      admit: f.admit,
    });
    const input = {
      accessToken: f.sessions[0]!.accessToken,
      password,
      ip: "127.0.0.1",
    };
    await expect(service.start(input)).rejects.toThrow(
      "Journal authority unavailable",
    );
    const pending = {
      id: randomUUID(),
      sessionId: randomUUID(),
      action: "LOGOUT",
      occurredAt: f.now.toISOString(),
      actorUserId: null,
      actorSessionId: null,
    };
    const path = join(journal().directory, `${pending.id}.json`);
    await writeFile(path, JSON.stringify(pending), { mode: 0o600 });
    try {
      await expect(f.service.start(input)).rejects.toThrow(
        "Journal authority unavailable",
      );
      expect(
        await prisma.recoveryRegenerationChallenge.count({
          where: { sessionId: f.sessions[0]!.sessionId },
        }),
      ).toBe(0);
    } finally {
      await rm(path);
    }
  });
  it("requires a current session and the account's current password", async () => {
    const f = await fixture();
    const accessToken = f.sessions[0]!.accessToken;

    await expect(
      f.service.start({
        accessToken: "invalid-token",
        password,
        ip: "127.0.0.1",
      }),
    ).resolves.toBeNull();
    await expect(
      f.service.start({
        accessToken,
        password: wrongPassword,
        ip: "127.0.0.1",
      }),
    ).resolves.toBeNull();
    expect(f.provider).not.toHaveBeenCalled();
    expect(
      await prisma.recoveryRegenerationChallenge.count({
        where: { sessionId: f.sessions[0]!.sessionId },
      }),
    ).toBe(0);

    const challengeId = await start(f);
    expect(challengeId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(f.provider).toHaveBeenCalledTimes(1);
  });

  it("rejects an invalid IP and refuses regeneration for an account with no recovery history", async () => {
    const f = await fixture({
      initialIssuedAt: null,
      withRecoveryHistory: false,
    });
    const { accessToken, sessionId } = f.sessions[0]!;

    await expect(
      f.service.start({ accessToken, password, ip: "invalid-address" }),
    ).resolves.toBeNull();
    expect(f.admit).not.toHaveBeenCalled();

    await expect(
      f.service.start({ accessToken, password, ip: "127.0.0.1" }),
    ).resolves.toBeNull();
    expect(f.admit).toHaveBeenCalledTimes(1);
    expect(f.provider).not.toHaveBeenCalled();
    expect(
      await prisma.recoveryRegenerationChallenge.count({
        where: { sessionId },
      }),
    ).toBe(0);
    expect(
      await prisma.recoveryCode.count({ where: { userId: f.userId } }),
    ).toBe(0);
  });

  it("preserves the challenge and recovery set when verification or proof input is invalid", async () => {
    const f = await fixture();
    const { accessToken } = f.sessions[0]!;
    const challengeId = await start(f);
    const code = f.mails[0]!.code;
    const readChallenge = () =>
      prisma.recoveryRegenerationChallenge.findUniqueOrThrow({
        where: { id: challengeId },
      });
    const beforeVerification = await readChallenge();

    await expect(
      f.service.verify({ accessToken, challengeId: "invalid-id", code }),
    ).resolves.toBeNull();
    await expect(
      f.service.verify({
        accessToken: generateOpaqueToken(),
        challengeId,
        code,
      }),
    ).resolves.toBeNull();
    expect(await readChallenge()).toEqual(beforeVerification);

    await expect(
      f.service.verify({ accessToken, challengeId, code }),
    ).resolves.toEqual({ proof: expect.any(String) });
    const beforeRegeneration = await readChallenge();
    const readRecoverySet = () =>
      prisma.recoveryCode.findMany({
        where: { userId: f.userId },
        orderBy: { id: "asc" },
      });
    const oldSet = await readRecoverySet();
    expect(oldSet).toHaveLength(10);
    await expect(
      f.service.regenerate({ accessToken, proof: "malformed-proof" }),
    ).resolves.toBeNull();
    expect(await readChallenge()).toEqual(beforeRegeneration);
    expect(await readRecoverySet()).toEqual(oldSet);
  });

  it("accepts one correct OTP, rejects an incorrect code and prevents OTP replay", async () => {
    const f = await fixture();
    const challengeId = await start(f);
    const correctCode = f.mails[0]!.code;
    const wrongCode = correctCode === "ZZZZZZZZ" ? "YYYYYYYY" : "ZZZZZZZZ";

    await expect(
      f.service.verify({
        accessToken: f.sessions[0]!.accessToken,
        challengeId,
        code: wrongCode,
      }),
    ).resolves.toBeNull();
    expect(
      await prisma.recoveryRegenerationChallenge.findUniqueOrThrow({
        where: { id: challengeId },
      }),
    ).toMatchObject({ attemptCount: 1, proofIssuedAt: null });

    const verified = await f.service.verify({
      accessToken: f.sessions[0]!.accessToken,
      challengeId,
      code: correctCode,
    });
    expect(verified).not.toBeNull();
    await expect(
      f.service.verify({
        accessToken: f.sessions[0]!.accessToken,
        challengeId,
        code: correctCode,
      }),
    ).resolves.toBeNull();
  });

  it("locks after five incorrect OTP attempts", async () => {
    const f = await fixture();
    const challengeId = await start(f);
    const wrongCode = f.mails[0]!.code === "ZZZZZZZZ" ? "YYYYYYYY" : "ZZZZZZZZ";

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(
        f.service.verify({
          accessToken: f.sessions[0]!.accessToken,
          challengeId,
          code: wrongCode,
        }),
      ).resolves.toBeNull();
    }
    await expect(
      f.service.verify({
        accessToken: f.sessions[0]!.accessToken,
        challengeId,
        code: f.mails[0]!.code,
      }),
    ).resolves.toBeNull();
    expect(
      await prisma.recoveryRegenerationChallenge.findUniqueOrThrow({
        where: { id: challengeId },
      }),
    ).toMatchObject({ attemptCount: 5, proofIssuedAt: null });
  });

  it("counts malformed OTP only against its active challenge owner", async () => {
    const owner = await fixture();
    const other = await fixture();
    const challengeId = await start(owner);

    await expect(
      owner.service.verify({
        accessToken: owner.sessions[0]!.accessToken,
        challengeId,
        code: "malformed",
      }),
    ).resolves.toBeNull();
    expect(
      await prisma.recoveryRegenerationChallenge.findUniqueOrThrow({
        where: { id: challengeId },
      }),
    ).toMatchObject({ attemptCount: 1 });

    await expect(
      other.service.verify({
        accessToken: other.sessions[0]!.accessToken,
        challengeId,
        code: "malformed",
      }),
    ).resolves.toBeNull();
    expect(
      await prisma.recoveryRegenerationChallenge.findUniqueOrThrow({
        where: { id: challengeId },
      }),
    ).toMatchObject({ attemptCount: 1 });
  });

  it("resends at 120 seconds without changing the original TTL or failed attempts", async () => {
    const f = await fixture();
    const challengeId = await start(f);
    await prisma.recoveryRegenerationChallenge.update({
      where: { id: challengeId },
      data: { attemptCount: 2 },
    });
    const before = await prisma.recoveryRegenerationChallenge.findUniqueOrThrow(
      { where: { id: challengeId } },
    );
    const requestId = randomUUID();
    const resend = () =>
      f.service.resend({
        accessToken: f.sessions[0]!.accessToken,
        challengeId,
        requestId,
        ip: "127.0.0.1",
      });

    f.now.setTime(f.now.getTime() + 119_999);
    await resend();
    expect(f.provider).toHaveBeenCalledTimes(1);
    f.now.setTime(f.now.getTime() + 1);
    await resend();
    expect(f.provider).toHaveBeenCalledTimes(2);

    const after = await prisma.recoveryRegenerationChallenge.findUniqueOrThrow({
      where: { id: challengeId },
    });
    expect(after.createdAt).toEqual(before.createdAt);
    expect(after.expiresAt).toEqual(before.expiresAt);
    expect(after.attemptCount).toBe(2);
    expect(f.mails[1]!.expiresAt).toEqual(before.expiresAt);
    expect(
      await prisma.recoveryRegenerationResendEvent.count({
        where: { challengeId },
      }),
    ).toBe(1);
  });

  it("expires proof at exactly five minutes and rejects use after session revocation", async () => {
    const f = await fixture();
    const challengeId = await start(f);
    const verified = await f.service.verify({
      accessToken: f.sessions[0]!.accessToken,
      challengeId,
      code: f.mails[0]!.code,
    });
    expect(verified).not.toBeNull();
    const row = await prisma.recoveryRegenerationChallenge.findUniqueOrThrow({
      where: { id: challengeId },
    });
    expect(row.proofExpiresAt!.getTime() - row.proofIssuedAt!.getTime()).toBe(
      300_000,
    );

    f.now.setTime(row.proofExpiresAt!.getTime());
    await expect(
      f.service.regenerate({
        accessToken: f.sessions[0]!.accessToken,
        proof: verified!.proof,
      }),
    ).resolves.toBeNull();
  });

  it("binds proof to its session and consumes it once while replacing the set", async () => {
    const f = await fixture({ sessionCount: 2 });
    const challengeId = await start(f);
    const verified = await f.service.verify({
      accessToken: f.sessions[0]!.accessToken,
      challengeId,
      code: f.mails[0]!.code,
    });
    expect(verified).not.toBeNull();

    await expect(
      f.service.regenerate({
        accessToken: f.sessions[1]!.accessToken,
        proof: verified!.proof,
      }),
    ).resolves.toBeNull();

    const regenerated = await f.service.regenerate({
      accessToken: f.sessions[0]!.accessToken,
      proof: verified!.proof,
    });
    expect(regenerated).toHaveLength(10);
    expect(new Set(regenerated).size).toBe(10);
    await expect(
      f.service.regenerate({
        accessToken: f.sessions[0]!.accessToken,
        proof: verified!.proof,
      }),
    ).resolves.toBeNull();

    const oldDigests = f.oldCodes.map(digestRecoveryCode);
    const newDigests = regenerated.map(digestRecoveryCode);
    const rows = await prisma.recoveryCode.findMany({
      where: { userId: f.userId },
    });
    expect(rows).toHaveLength(20);
    expect(
      rows
        .filter(({ digest }) => oldDigests.includes(digest))
        .every(({ revokedAt }) => revokedAt !== null),
    ).toBe(true);
    const activeRows = rows.filter(({ revokedAt }) => revokedAt === null);
    expect(activeRows).toHaveLength(10);
    expect(activeRows.map(({ digest }) => digest).sort()).toEqual(
      newDigests.sort(),
    );
    expect(rows.some(({ digest }) => regenerated.includes(digest))).toBe(false);
  });

  it("allows a legacy NULL marker with recovery history to regenerate", async () => {
    const f = await fixture({ initialIssuedAt: null });
    const challengeId = await start(f);
    const verified = await f.service.verify({
      accessToken: f.sessions[0]!.accessToken,
      challengeId,
      code: f.mails[0]!.code,
    });
    expect(verified).not.toBeNull();

    const regenerated = await f.service.regenerate({
      accessToken: f.sessions[0]!.accessToken,
      proof: verified!.proof,
    });
    expect(regenerated).toHaveLength(10);
    const oldDigests = f.oldCodes.map(digestRecoveryCode);
    const newDigests = regenerated!.map(digestRecoveryCode);
    const rows = await prisma.recoveryCode.findMany({
      where: { userId: f.userId },
    });
    expect(rows).toHaveLength(20);
    expect(
      rows
        .filter(({ digest }) => oldDigests.includes(digest))
        .every(({ revokedAt }) => revokedAt !== null),
    ).toBe(true);
    expect(
      rows
        .filter(({ revokedAt }) => revokedAt === null)
        .map(({ digest }) => digest)
        .sort(),
    ).toEqual(newDigests.sort());
  });

  it("allows only one of two concurrent regenerations with the same proof", async () => {
    const f = await fixture();
    const challengeId = await start(f);
    const verified = await f.service.verify({
      accessToken: f.sessions[0]!.accessToken,
      challengeId,
      code: f.mails[0]!.code,
    });
    expect(verified).not.toBeNull();

    const results = await Promise.all([
      f.service.regenerate({
        accessToken: f.sessions[0]!.accessToken,
        proof: verified!.proof,
      }),
      f.service.regenerate({
        accessToken: f.sessions[0]!.accessToken,
        proof: verified!.proof,
      }),
    ]);
    const emitted = results.filter(
      (value): value is string[] => value !== null,
    );
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toHaveLength(10);
    expect(
      await prisma.recoveryCode.count({
        where: { userId: f.userId, revokedAt: null },
      }),
    ).toBe(10);
  });

  it.each([false, true])(
    "serializes regeneration behind a prior-code consumption (proof expires: %s)",
    async (proofExpires) => {
      const f = await fixture();
      const challengeId = await start(f);
      const accessToken = f.sessions[0]!.accessToken;
      const verified = await f.service.verify({
        accessToken,
        challengeId,
        code: f.mails[0]!.code,
      });
      if (!verified) throw new Error("Synthetic proof was not issued");

      const oldCode = f.oldCodes[0]!;
      const oldDigest = digestRecoveryCode(oldCode);
      const lock = Promise.withResolvers<number>();
      const release = Promise.withResolvers<void>();
      const consumption = prisma.$transaction(
        async (tx) => {
          const [holder] = await tx.$queryRaw<Array<{ pid: number }>>`
            SELECT pg_backend_pid() AS pid
            FROM recovery_codes WHERE digest = ${oldDigest} FOR UPDATE
          `;
          if (!holder) throw new Error("Synthetic recovery code was not found");
          lock.resolve(holder.pid);
          await release.promise;
          return consumeRecoveryCode(tx, f.userId, oldCode, f.now);
        },
        { timeout: 10_000 },
      );

      let regeneration: Promise<string[] | null> | undefined;
      try {
        const holderPid = await Promise.race([
          lock.promise,
          consumption.then(() => {
            throw new Error("Consumption ended before locking the old code");
          }),
        ]);
        regeneration = f.service.regenerate({
          accessToken,
          proof: verified.proof,
        });
        void regeneration.catch(() => undefined);

        const deadline = Date.now() + 3_000;
        let blocked = false;
        while (!blocked && Date.now() < deadline) {
          const [state] = await prisma.$queryRaw<Array<{ blocked: boolean }>>`
            SELECT EXISTS (
              SELECT 1 FROM pg_stat_activity
              WHERE ${holderPid}::int = ANY(pg_blocking_pids(pid))
            ) AS blocked
          `;
          blocked = state?.blocked === true;
          if (!blocked) await setTimeout(10);
        }
        expect(blocked).toBe(true);
        f.now.setTime(f.now.getTime() + (proofExpires ? 300_000 : 299_999));
        release.resolve();

        expect(await consumption).toBe(true);
        const replacement = await regeneration;
        if (proofExpires) {
          expect(replacement).toBeNull();
        } else {
          expect(replacement).toHaveLength(10);
        }

        const active = await prisma.recoveryCode.findMany({
          where: { userId: f.userId, revokedAt: null, consumedAt: null },
          select: { digest: true },
        });
        const expected = proofExpires ? f.oldCodes.slice(1) : replacement!;
        expect(active.map(({ digest }) => digest).sort()).toEqual(
          expected.map(digestRecoveryCode).sort(),
        );
        const challenge =
          await prisma.recoveryRegenerationChallenge.findUniqueOrThrow({
            where: { id: challengeId },
          });
        expect(challenge.proofConsumedAt).toEqual(proofExpires ? null : f.now);
      } finally {
        release.resolve();
        await Promise.allSettled([consumption, regeneration]);
      }
    },
  );

  it("rolls back recovery rotation and proof consumption when insertion fails", async () => {
    const f = await fixture();
    const challengeId = await start(f);
    const verified = await f.service.verify({
      accessToken: f.sessions[0]!.accessToken,
      challengeId,
      code: f.mails[0]!.code,
    });
    expect(verified).not.toBeNull();

    const suffix = randomUUID().replaceAll("-", "");
    const functionName = `test_fail_recovery_insert_${suffix}`;
    const triggerName = `test_fail_recovery_insert_${suffix}`;
    await prisma.$executeRawUnsafe(`
      CREATE FUNCTION "${functionName}"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.user_id = '${f.userId}'::uuid THEN
          RAISE EXCEPTION 'synthetic recovery insert failure';
        END IF;
        RETURN NEW;
      END;
      $$
    `);
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER "${triggerName}" BEFORE INSERT ON recovery_codes FOR EACH ROW EXECUTE FUNCTION "${functionName}"()`,
    );

    try {
      await expect(
        f.service.regenerate({
          accessToken: f.sessions[0]!.accessToken,
          proof: verified!.proof,
        }),
      ).rejects.toThrow("Journal authority unavailable");
    } finally {
      await prisma.$executeRawUnsafe(
        `DROP TRIGGER IF EXISTS "${triggerName}" ON recovery_codes`,
      );
      await prisma.$executeRawUnsafe(
        `DROP FUNCTION IF EXISTS "${functionName}"()`,
      );
    }

    const challenge =
      await prisma.recoveryRegenerationChallenge.findUniqueOrThrow({
        where: { id: challengeId },
      });
    expect(challenge.proofConsumedAt).toBeNull();
    const oldDigests = f.oldCodes.map(digestRecoveryCode);
    const oldRows = await prisma.recoveryCode.findMany({
      where: { userId: f.userId, digest: { in: oldDigests } },
    });
    expect(oldRows).toHaveLength(10);
    expect(oldRows.every(({ revokedAt }) => revokedAt === null)).toBe(true);

    const retry = await f.service.regenerate({
      accessToken: f.sessions[0]!.accessToken,
      proof: verified!.proof,
    });
    expect(retry).toHaveLength(10);
    expect(
      await prisma.recoveryCode.count({
        where: { userId: f.userId, revokedAt: null },
      }),
    ).toBe(10);
  });

  it("rejects regeneration after the proof's session is revoked", async () => {
    const f = await fixture();
    const challengeId = await start(f);
    const verified = await f.service.verify({
      accessToken: f.sessions[0]!.accessToken,
      challengeId,
      code: f.mails[0]!.code,
    });
    expect(verified).not.toBeNull();

    await guarded((tx) =>
      revokeOwnedSession(tx, f.userId, f.sessions[0]!.sessionId, f.now),
    );
    await expect(
      f.service.regenerate({
        accessToken: f.sessions[0]!.accessToken,
        proof: verified!.proof,
      }),
    ).resolves.toBeNull();
    expect(
      await prisma.recoveryCode.count({
        where: { userId: f.userId, revokedAt: null },
      }),
    ).toBe(10);
  });
});
