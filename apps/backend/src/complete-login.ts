import { registerDevice, type DeviceEnrollment } from "./trusted-device.js";
import type { PrismaClient } from "@prisma/client";
import { verifyAndConsumeLoginChallenge } from "./login-challenge.js";
import type {
  OwnedSessionSummary,
  SessionIssueResult,
} from "./session-tokens.js";
import {
  issueAuthenticatedSession,
  listOwnedActiveSessions,
} from "./session-tokens.js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type LoginCompletionResult =
  | Extract<SessionIssueResult, { status: "issued" }>
  | { status: "denied" }
  | { status: "selection-required"; sessions?: OwnedSessionSummary[] }
  | { status: "invalid-selection" };

class SessionIssueAbort extends Error {
  constructor(
    readonly status:
      | "selection-required"
      | "invalid-selection"
      | "unknown-user"
      | "expired-challenge",
  ) {
    super("Session issuance could not complete");
  }
}

/** Verifies LOGIN and issues the full session in one database transaction. */
export async function completeLoginAndIssueSession(
  prisma: PrismaClient,
  challengeId: string,
  attemptToken: unknown,
  code: unknown,
  hmacKey: Uint8Array,
  selectedSessionId: string | null,
  now: Date | (() => Date),
  device?: DeviceEnrollment,
): Promise<LoginCompletionResult> {
  try {
    return await prisma.$transaction(async (transaction) => {
      if (!UUID_PATTERN.test(challengeId)) return { status: "denied" };
      // Preserve the lock order shared with resend, and read the clock only
      // after both locks: a challenge can expire while waiting for the account.
      const [candidate] = await transaction.$queryRaw<
        Array<{ user_id: string }>
      >`
        SELECT user_id FROM login_challenges
        WHERE id = ${challengeId}::uuid FOR UPDATE
      `;
      if (!candidate) return { status: "denied" };
      const [account] = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM users WHERE id = ${candidate.user_id}::uuid FOR UPDATE
      `;
      if (!account) return { status: "denied" };
      const userId = await verifyAndConsumeLoginChallenge(
        transaction,
        challengeId,
        attemptToken,
        code,
        hmacKey,
        now,
      );
      if (userId === null) return { status: "denied" };

      const issued = await issueAuthenticatedSession(
        transaction,
        userId,
        selectedSessionId,
        typeof now === "function" ? now() : now,
      );
      if (issued.status === "selection-required") {
        // The attempt token and OTP remain a restricted, short-lived context:
        // they cannot authorize ordinary requests and must both be presented
        // again to select a session. The original expiry and failures remain.
        const checkedAt = typeof now === "function" ? now() : now;
        const restored = await transaction.loginChallenge.updateMany({
          where: { id: challengeId, userId, expiresAt: { gt: checkedAt } },
          data: { consumedAt: null },
        });
        if (restored.count !== 1) return { status: "denied" };
        const sessions = await listOwnedActiveSessions(
          transaction,
          userId,
          checkedAt,
        );
        return { status: "selection-required", sessions };
      }
      if (issued.status !== "issued")
        throw new SessionIssueAbort(issued.status);
      // Issuance can wait for the selected session's lock. Do not commit a
      // session if the LOGIN challenge expired while that lock was pending.
      const issuedAt = typeof now === "function" ? now() : now;
      const [validChallenge] = await transaction.$queryRaw<
        Array<{ id: string }>
      >`
        SELECT id FROM login_challenges WHERE id = ${challengeId}::uuid
          AND user_id = ${userId}::uuid AND consumed_at IS NOT NULL AND expires_at > ${issuedAt}
      `;
      if (!validChallenge) throw new SessionIssueAbort("expired-challenge");
      if (device) await registerDevice(transaction, userId, device, issuedAt);
      return issued;
    });
  } catch (error) {
    if (!(error instanceof SessionIssueAbort)) throw error;
    return error.status === "unknown-user" ||
      error.status === "expired-challenge"
      ? { status: "denied" }
      : { status: error.status };
  }
}
