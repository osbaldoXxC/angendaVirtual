import type { PrismaClient } from "@prisma/client";
import { verifyAndConsumeLoginChallenge } from "./login-challenge.js";
import type { SessionIssueResult } from "./session-tokens.js";
import { issueAuthenticatedSession } from "./session-tokens.js";

export type LoginCompletionResult =
  | Extract<SessionIssueResult, { status: "issued" }>
  | { status: "denied" }
  | { status: "selection-required" }
  | { status: "invalid-selection" };

class SessionIssueAbort extends Error {
  constructor(
    readonly status:
      "selection-required" | "invalid-selection" | "unknown-user" | "denied",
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
): Promise<LoginCompletionResult> {
  try {
    return await prisma.$transaction(async (transaction) => {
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
        now,
      );
      if (typeof now === "function") {
        // The account or a session selected for replacement can block issuance.
        const { expiresAt } =
          await transaction.loginChallenge.findUniqueOrThrow({
            where: { id: challengeId },
            select: { expiresAt: true },
          });
        if (!(now().getTime() < expiresAt.getTime())) {
          throw new SessionIssueAbort("denied");
        }
      }
      if (issued.status !== "issued")
        throw new SessionIssueAbort(issued.status);
      return issued;
    });
  } catch (error) {
    if (!(error instanceof SessionIssueAbort)) throw error;
    return error.status === "unknown-user"
      ? { status: "denied" }
      : { status: error.status };
  }
}
