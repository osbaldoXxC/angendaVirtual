import {
  withExperimentalJournalGuard,
  type ExperimentalJournalOptions,
} from "./durable-experimental-closure.js";
import type { PrismaClient } from "@prisma/client";
import { verifyAndConsumeLoginChallenge } from "./login-challenge.js";
import type { SessionIssueResult } from "./session-tokens.js";
import {
  issueAuthenticatedSession,
  listOwnedActiveSessions,
} from "./session-tokens.js";

type SelectableSession = {
  id: string;
  deviceLabel: string | null;
  lastActivityAt: Date;
};

export type LoginCompletionResult =
  | Extract<SessionIssueResult, { status: "issued" }>
  | { status: "denied" }
  | { status: "selection-required"; sessions: SelectableSession[] }
  | { status: "invalid-selection" };

class SessionIssueAbort extends Error {
  constructor(
    readonly status:
      "selection-required" | "invalid-selection" | "unknown-user" | "denied",
    readonly sessions: SelectableSession[] = [],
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
  journal?: ExperimentalJournalOptions,
): Promise<LoginCompletionResult> {
  if (!journal || journal.prisma !== prisma)
    throw new Error("Journal authority unavailable");
  let abort: SessionIssueAbort | undefined;
  try {
    const guarded = await withExperimentalJournalGuard<LoginCompletionResult>({
      ...journal,
      work: async (transaction) => {
        try {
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
            { userId, sessionId: null },
          );
          let selectableSessions: SelectableSession[] = [];
          if (issued.status === "selection-required") {
            const selectedAt = typeof now === "function" ? now() : now;
            const sessions = await listOwnedActiveSessions(
              transaction,
              userId,
              selectedAt,
            );
            selectableSessions = sessions.map(
              ({ id, deviceLabel, lastActivityAt }) => ({
                id,
                deviceLabel,
                lastActivityAt,
              }),
            );
          }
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
            throw new SessionIssueAbort(issued.status, selectableSessions);
          return issued;
        } catch (error) {
          if (error instanceof SessionIssueAbort) abort = error;
          throw error;
        }
      },
    });
    if (abort) throw abort;
    if (guarded.status !== "ok")
      throw new Error("Journal authority unavailable");
    return guarded.value;
  } catch (error) {
    if (!(error instanceof SessionIssueAbort)) throw error;
    if (error.status === "unknown-user") return { status: "denied" };
    if (error.status === "selection-required") {
      return { status: error.status, sessions: error.sessions };
    }
    return { status: error.status };
  }
}
