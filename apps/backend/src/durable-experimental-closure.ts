import { randomUUID } from "node:crypto";
import {
  lockExperimentalGeneration,
  type ExperimentalGenerationIdentity,
} from "./experimental-generation-fence.js";
import type { Prisma, PrismaClient } from "@prisma/client";
import {
  ClosureIntentJournal,
  parseClosureIntent,
  type AuthorizedClosureIntent,
  type ClosureIntent,
  type ClosureJournalCoordinator,
} from "./closure-intent-journal.js";

export type ExperimentalJournalOptions = {
  prisma: PrismaClient;
  directory: string;
  expectedStoreId: string;
  expectedDbEpoch: string;
  generation: ExperimentalGenerationIdentity;
};
type Options = ExperimentalJournalOptions;

// The capability exists only while a verified guard callback is running. It
// cannot be minted by callers, nor reused after the transaction settles.
const admittedTransactions = new WeakSet<Prisma.TransactionClient>();

export function assertExperimentalJournalGuard(
  tx: Prisma.TransactionClient,
): void {
  if (!admittedTransactions.has(tx))
    throw new Error("Journal authority unavailable");
}

async function withAdmittedTransaction<T>(
  tx: Prisma.TransactionClient,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  admittedTransactions.add(tx);
  try {
    return await work(tx);
  } finally {
    admittedTransactions.delete(tx);
  }
}

type Outcome =
  | { status: "committed"; intent: ClosureIntent }
  | { status: "declined" | "unavailable" | "indeterminate" | "conflict" };

export async function lookupClosureIntent(
  tx: Prisma.TransactionClient,
  intent: ClosureIntent,
) {
  const rows = await tx.$queryRaw<
    Array<{ content: string; valid: boolean | null }>
  >`
    SELECT o.content, (a.session_id = ${intent.sessionId}::uuid
      AND a.owner_id = s.user_id
      AND s.revoked_at = ${new Date(intent.occurredAt)}
      AND a.action = ${intent.action}
      AND a.occurred_at = ${new Date(intent.occurredAt)}
      AND a.actor_user_id IS NOT DISTINCT FROM ${intent.actorUserId}::uuid
      AND a.actor_session_id IS NOT DISTINCT FROM ${intent.actorSessionId}::uuid) AS valid
    FROM closure_operation o
    LEFT JOIN session_security_audit a ON a.id = o.audit_id
    LEFT JOIN auth_sessions s ON s.id = a.session_id
    WHERE o.id = ${intent.id}::uuid`;
  if (!rows[0]) return "absent" as const;
  return rows[0].content === JSON.stringify(intent) && rows[0].valid
    ? ("committed" as const)
    : ("conflict" as const);
}

async function withJournal<T>(
  options: Options,
  callback: (
    tx: Prisma.TransactionClient,
    access: Parameters<
      Parameters<ClosureIntentJournal["withExclusivePublisher"]>[0]
    >[0],
  ) => Promise<T>,
): Promise<T> {
  let active: Prisma.TransactionClient | undefined;
  const coordinator: ClosureJournalCoordinator = {
    withExclusiveLock(fn) {
      return options.prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(1094927428, 1129074515)`;
          if (
            !options.generation ||
            options.generation.storeId !== options.expectedStoreId ||
            options.generation.dbEpoch !== options.expectedDbEpoch ||
            !(await lockExperimentalGeneration(tx, options.generation))
          )
            throw new Error("Generation unavailable");
          active = tx;
          try {
            return await fn({
              isIntentCommitted: async (intent) =>
                (await lookupClosureIntent(tx, intent)) === "committed",
            });
          } finally {
            active = undefined;
          }
        },
        { timeout: 30000 },
      );
    },
  };
  const opened = await ClosureIntentJournal.openExisting({
    ...options,
    coordinator,
  });
  if (opened.status !== "ok") throw new Error("Journal unavailable");
  return opened.value.withExclusivePublisher(async (access) => {
    if (!active) throw new Error("Transaction unavailable");
    return callback(active, access);
  });
}

/** Opt-in experiment only: all protected work must use this transaction and
 * settle before returning. Nonparticipants and storage rollback are not fenced. */
export async function withExperimentalJournalGuard<T>(
  options: Options & { work: (tx: Prisma.TransactionClient) => Promise<T> },
): Promise<
  { status: "ok"; value: T } | { status: "unavailable" | "indeterminate" }
> {
  let admitted = false;
  try {
    return await withJournal(options, async (tx, access) => {
      if (
        (await access.syncStore()).status !== "ok" ||
        (await access.scan()).status !== "clear"
      )
        return { status: "unavailable" } as const;
      admitted = true;
      return {
        status: "ok",
        value: await withAdmittedTransaction(tx, options.work),
      } as const;
    });
  } catch {
    return { status: admitted ? "indeterminate" : "unavailable" };
  }
}

/** Experimental only: no HTTP entry point or global write interlock is installed. */
export async function durableExperimentalClosure(
  options: Options & {
    intent: AuthorizedClosureIntent;
    actorAccessTokenDigest?: string;
    authorize: (
      tx: Prisma.TransactionClient,
      intent: Readonly<ClosureIntent>,
      ownerId: string,
    ) => Promise<boolean>;
    apply: (
      revokeTarget: () => void,
      intent: Readonly<ClosureIntent>,
    ) => void | Promise<void>;
  },
): Promise<Outcome> {
  let published = false;
  try {
    const intent = Object.freeze(parseClosureIntent(options.intent));
    const occurredAt = new Date(intent.occurredAt);
    if (
      occurredAt.toISOString() !== intent.occurredAt ||
      (intent.actorSessionId !== null && intent.actorUserId === null)
    )
      return { status: "unavailable" };
    if (
      (intent.action === "REMOTE_REVOKE" || intent.actorSessionId !== null) &&
      (!intent.actorUserId ||
        !intent.actorSessionId ||
        !options.actorAccessTokenDigest)
    )
      return { status: "unavailable" };
    return await withJournal(options, async (tx, access): Promise<Outcome> => {
      if ((await access.syncStore()).status !== "ok")
        return { status: "unavailable" };
      const state = await lookupClosureIntent(tx, intent);
      if (state === "conflict") return { status: "conflict" };
      const pending = await access.scanRecover();
      if (pending.status === "unavailable") return { status: "unavailable" };
      if (pending.status === "pending") {
        const same = pending.intents.find((item) => item.id === intent.id);
        if (same && JSON.stringify(same) !== JSON.stringify(intent))
          return { status: "conflict" };
        if (pending.intents.some((item) => item.id !== intent.id))
          return { status: "unavailable" };
      }
      if (state === "committed") {
        // Sync even if the entry is absent after an uncertain prior unlink.
        const ack = await access.ackExact(intent);
        if (ack.status !== "ok") return { status: "indeterminate" };
        return { status: "committed", intent };
      }
      // This is only an owner hint. Authorization must acquire its account and
      // actor locks before any target lock, then the target is revalidated below.
      const [target] = await tx.$queryRaw<Array<{ ownerId: string }>>`
        SELECT user_id AS "ownerId" FROM auth_sessions
        WHERE id = ${intent.sessionId}::uuid AND revoked_at IS NULL`;
      if (!target) return { status: "declined" };
      const authorize = () => options.authorize(tx, intent, target.ownerId);
      // A new closure can use guarded session services during authorization.
      // An exact retry may reconcile its own pending intent, but that pending
      // intent still blocks guarded services.
      const authorized =
        pending.status === "clear"
          ? await withAdmittedTransaction(tx, authorize)
          : await authorize();
      if (!authorized) return { status: "declined" };
      const [lockedTarget] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM auth_sessions
        WHERE id = ${intent.sessionId}::uuid AND user_id = ${target.ownerId}::uuid
        FOR UPDATE`;
      if (!lockedTarget) return { status: "declined" };
      // Use live database time after the row lock and authorization have completed.
      const [eligible] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM auth_sessions
        WHERE id = ${intent.sessionId}::uuid AND user_id = ${target.ownerId}::uuid
          AND revoked_at IS NULL AND containment_action IS NULL
          AND expires_at > clock_timestamp()`;
      if (!eligible) return { status: "declined" };
      published = true;
      const recorded = await access.publish(intent);
      if (recorded.status === "conflict") return { status: "conflict" };
      if (recorded.status !== "ok") throw new Error("Publication uncertain");
      let requested = false;
      await options.apply(() => {
        requested = true;
      }, intent);
      if (!requested) throw new Error("Target revocation was not requested");
      const [revoked] = options.actorAccessTokenDigest
        ? await tx.$queryRaw<Array<{ ownerId: string }>>`
        UPDATE auth_sessions SET revoked_at = ${occurredAt}
        WHERE id = ${intent.sessionId}::uuid AND user_id = ${target.ownerId}::uuid
          AND revoked_at IS NULL AND containment_action IS NULL
          AND expires_at > clock_timestamp()
          AND EXISTS (SELECT 1 FROM auth_sessions actor
            WHERE actor.id = ${intent.actorSessionId}::uuid
              AND actor.user_id = ${intent.actorUserId}::uuid
              AND actor.user_id = ${target.ownerId}::uuid
              AND actor.access_token_digest = ${options.actorAccessTokenDigest}
              AND actor.revoked_at IS NULL AND actor.containment_action IS NULL
              AND actor.access_expires_at > clock_timestamp()
              AND actor.expires_at > clock_timestamp())
        RETURNING user_id AS "ownerId"`
        : await tx.$queryRaw<Array<{ ownerId: string }>>`
        UPDATE auth_sessions SET revoked_at = ${occurredAt}
        WHERE id = ${intent.sessionId}::uuid AND user_id = ${target.ownerId}::uuid
          AND revoked_at IS NULL AND containment_action IS NULL
          AND expires_at > clock_timestamp()
        RETURNING user_id AS "ownerId"`;
      if (revoked?.ownerId !== target.ownerId)
        throw new Error("Target revocation was not confirmed");
      const auditId = randomUUID();
      await tx.$executeRaw`INSERT INTO session_security_audit
        (id, owner_id, session_id, actor_user_id, actor_session_id, action, occurred_at)
        VALUES (${auditId}::uuid, ${revoked.ownerId}::uuid, ${intent.sessionId}::uuid,
          ${intent.actorUserId}::uuid, ${intent.actorSessionId}::uuid, ${intent.action}, ${occurredAt})`;
      await tx.$executeRaw`INSERT INTO closure_operation (id, content, audit_id)
        VALUES (${intent.id}::uuid, ${JSON.stringify(intent)}, ${auditId}::uuid)`;
      if ((await lookupClosureIntent(tx, intent)) !== "committed")
        throw new Error("Target revocation and audit did not match");
      // The file remains pending until a later transaction confirms this commit.
      return { status: "committed", intent };
    });
  } catch {
    return { status: published ? "indeterminate" : "unavailable" };
  }
}

/** Reconcile only confirmed operations. Uncommitted operations remain pending. */
export async function reconcileExperimentalClosures(options: Options): Promise<{
  status: "clear" | "pending" | "unavailable" | "indeterminate" | "conflict";
}> {
  let removing = false;
  try {
    return await withJournal(options, async (tx, access) => {
      if ((await access.syncStore()).status !== "ok")
        return { status: "unavailable" };
      const pending = await access.scanRecover();
      if (pending.status !== "pending") return { status: pending.status };
      let remaining = false;
      for (const intent of pending.intents) {
        const state = await lookupClosureIntent(tx, intent);
        if (state === "conflict") return { status: "conflict" };
        if (state === "absent") {
          remaining = true;
          continue;
        }
        removing = true;
        if ((await access.ackExact(intent)).status !== "ok")
          return { status: "indeterminate" };
      }
      return { status: remaining ? "pending" : "clear" };
    });
  } catch {
    return { status: removing ? "indeterminate" : "unavailable" };
  }
}
