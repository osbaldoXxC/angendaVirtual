import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { runAgendaMutation } from "./calendar-repository.js";
import type { Dispatch } from "./nlu-running-job.js";
import { digestOpaqueToken, generateOpaqueToken } from "./opaque-token.js";

const input = z.strictObject({
  kind: z.enum(["NLU", "STT"]),
  ownerId: z.uuid().transform((v) => v.toLowerCase()),
});
const identifier = z.uuid().transform((v) => v.toLowerCase());
type Result =
  | { status: "admitted"; jobId: string }
  | {
      status:
        | "saturated"
        | "unauthorized"
        | "not-found"
        | "unavailable"
        | "invalid"
        | "cancelled"
        | "cancellation-pending";
    };

async function lockCoordinator(tx: Prisma.TransactionClient): Promise<boolean> {
  const rows = await tx.$queryRaw<
    Array<{ singleton: boolean }>
  >`SELECT singleton FROM ml_coordinator WHERE singleton = TRUE FOR UPDATE`;
  return rows.length === 1;
}

async function expireWaiting(
  tx: Prisma.TransactionClient,
  now: Date,
): Promise<void> {
  await tx.$executeRaw`
    UPDATE ml_jobs SET status = 'EXPIRED', terminal_at = wait_until
    WHERE status = 'WAITING' AND wait_until <= ${now}
  `;
  // Once processing times out the slot is retained until actual stop is proven.
  await tx.$executeRaw`
    UPDATE ml_jobs SET status = 'STOP_REQUIRED'
    WHERE status = 'RUNNING' AND execution_until <= ${now}
  `;
}

async function authorizedScope(
  tx: Prisma.TransactionClient,
  userId: string,
  ownerId: string,
): Promise<boolean> {
  const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM calendars WHERE owner_id = ${ownerId}::uuid FOR UPDATE
  `;
  if (!calendar) return false;
  if (ownerId === userId) return true;
  const [link] = await tx.$queryRaw<Array<{ status: string }>>`
    SELECT status::text AS status FROM owner_assistant_links
    WHERE owner_id = ${ownerId}::uuid AND assistant_id = ${userId}::uuid FOR UPDATE
  `;
  return link?.status === "ACTIVE";
}

/** Admission stores only scoped metadata, never text, audio or results. */
export async function admitMlJob(
  prisma: PrismaClient,
  accessToken: unknown,
  body: unknown,
  clock: () => Date,
): Promise<Result> {
  const parsed = input.safeParse(body);
  if (!parsed.success) return { status: "invalid" };
  const result = await runAgendaMutation<Result | { status: "state-conflict" }>(
    prisma,
    async (tx, admit) => {
      const actor = await authenticateAccessToken(tx, accessToken, clock);
      if (!actor) return { status: "unauthorized" };
      if (!(await authorizedScope(tx, actor.userId, parsed.data.ownerId)))
        return { status: "not-found" };
      if (!(await lockCoordinator(tx))) return { status: "unavailable" };
      const current = await authenticateAccessToken(tx, accessToken, clock);
      if (!current || current.sessionId !== actor.sessionId)
        return { status: "unauthorized" };
      const now = clock();
      const [counts] = await tx.$queryRaw<
        Array<{ global_count: number; user_count: number }>
      >`
      SELECT COUNT(*)::int AS global_count,
        COUNT(*) FILTER (WHERE user_id = ${actor.userId}::uuid)::int AS user_count
      FROM ml_jobs WHERE status = 'WAITING' AND wait_until > ${now}
    `;
      if (!counts || counts.global_count >= 20 || counts.user_count >= 5)
        return { status: "state-conflict" };
      await admit();
      await expireWaiting(tx, now);
      const jobId = randomUUID(),
        waitUntil = new Date(now.getTime() + 60_000);
      await tx.$executeRaw`
      INSERT INTO ml_jobs (id, user_id, session_id, owner_id, kind, status, admitted_at, wait_until)
      VALUES (${jobId}::uuid, ${actor.userId}::uuid, ${actor.sessionId}::uuid, ${parsed.data.ownerId}::uuid,
        ${parsed.data.kind}, 'WAITING', ${now}, ${waitUntil})
    `;
      return { status: "admitted", jobId };
    },
  );
  return result.status === "state-conflict" ? { status: "saturated" } : result;
}

/** Cancel pending work immediately. Active work keeps its global slot until
 * an independently confirmed stop; no timeout or cancellation frees it. */
export async function cancelMlJob(
  prisma: PrismaClient,
  accessToken: unknown,
  jobId: string,
  clock: () => Date,
): Promise<Result> {
  const parsed = identifier.safeParse(jobId);
  if (!parsed.success) return { status: "invalid" };
  const result = await runAgendaMutation<
    | Result
    | {
        status: "state-conflict";
        cancellation: "cancelled" | "cancellation-pending";
      }
  >(prisma, async (tx, admit) => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" };
    const [scope] = await tx.$queryRaw<Array<{ owner_id: string }>>`
      SELECT owner_id FROM ml_jobs WHERE id = ${parsed.data}::uuid
        AND user_id = ${actor.userId}::uuid AND session_id = ${actor.sessionId}::uuid
    `;
    if (!scope) return { status: "not-found" };
    // Revoking a delegation must not prevent the submitting session from
    // cancelling its own job. Lock the scope in the same order as admission;
    // this grants no permission to inspect results or start processing.
    await authorizedScope(tx, actor.userId, scope.owner_id);
    if (!(await lockCoordinator(tx))) return { status: "unavailable" };
    const [job] = await tx.$queryRaw<
      Array<{
        status: string;
        owner_id: string;
        wait_until: Date;
        terminal_at: Date | null;
      }>
    >`
      SELECT status, owner_id, wait_until, terminal_at FROM ml_jobs
      WHERE id = ${parsed.data}::uuid AND user_id = ${actor.userId}::uuid AND session_id = ${actor.sessionId}::uuid
        AND owner_id = ${scope.owner_id}::uuid FOR UPDATE
    `;
    if (!job) return { status: "not-found" };
    const current = await authenticateAccessToken(tx, accessToken, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    const now = clock();
    if (job.terminal_at && now.getTime() - job.terminal_at.getTime() >= 900_000)
      return { status: "not-found" };
    if (job.status === "WAITING") {
      const status = job.wait_until <= now ? "EXPIRED" : "CANCELLED";
      const terminalAt = status === "EXPIRED" ? job.wait_until : now;
      if (now.getTime() - terminalAt.getTime() >= 900_000)
        return { status: "not-found" };
      await admit();
      await tx.$executeRaw`UPDATE ml_jobs SET status = ${status}, terminal_at = ${terminalAt} WHERE id = ${parsed.data}::uuid`;
      return { status: "cancelled" };
    }
    if (job.status === "RUNNING") {
      await admit();
      await tx.$executeRaw`UPDATE ml_jobs SET status = 'CANCEL_REQUESTED' WHERE id = ${parsed.data}::uuid`;
      return { status: "cancellation-pending" };
    }
    if (job.status === "CANCEL_REQUESTED" || job.status === "STOP_REQUIRED")
      return { status: "state-conflict", cancellation: "cancellation-pending" };
    return { status: "state-conflict", cancellation: "cancelled" };
  });
  return result.status === "state-conflict"
    ? { status: result.cancellation }
    : result;
}

/** Polling does not renew either deadline or terminal retention. */
export async function getMlJobStatus(
  prisma: PrismaClient,
  accessToken: unknown,
  jobId: string,
  clock: () => Date,
): Promise<{ status: string }> {
  const parsed = identifier.safeParse(jobId);
  if (!parsed.success) return { status: "invalid" };
  return prisma.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" };
    const [scope] = await tx.$queryRaw<Array<{ owner_id: string }>>`
      SELECT owner_id FROM ml_jobs WHERE id = ${parsed.data}::uuid
        AND user_id = ${actor.userId}::uuid AND session_id = ${actor.sessionId}::uuid
    `;
    if (!scope || !(await authorizedScope(tx, actor.userId, scope.owner_id)))
      return { status: "not-found" };
    if (!(await lockCoordinator(tx))) return { status: "unavailable" };
    const [job] = await tx.$queryRaw<
      Array<{
        status: string;
        wait_until: Date;
        execution_until: Date | null;
        terminal_at: Date | null;
      }>
    >`
      SELECT status, wait_until, execution_until, terminal_at FROM ml_jobs WHERE id = ${parsed.data}::uuid
        AND user_id = ${actor.userId}::uuid AND session_id = ${actor.sessionId}::uuid AND owner_id = ${scope.owner_id}::uuid FOR UPDATE
    `;
    const current = await authenticateAccessToken(tx, accessToken, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    if (!job) return { status: "not-found" };
    const now = clock();
    const expiredWaiting = job.status === "WAITING" && job.wait_until <= now;
    const terminalAt = expiredWaiting ? job.wait_until : job.terminal_at;
    if (terminalAt && now.getTime() - terminalAt.getTime() >= 900_000)
      return { status: "not-found" };
    if (expiredWaiting) return { status: "EXPIRED" };
    if (
      job.status === "RUNNING" &&
      job.execution_until &&
      job.execution_until <= now
    )
      return { status: "STOP_REQUIRED" };
    return { status: job.status };
  });
}

type Promotion =
  | { status: "running"; kind: "NLU" | "STT"; dispatch: Dispatch }
  | { status: "unavailable" };

/** Project the already-selected Redis grant into the durable execution fence.
 * This operation never selects a pending job or creates another active grant. */
export async function promoteMlJob(
  prisma: PrismaClient,
  input: {
    jobId: string;
    grantId: string;
    deadlineMs: number;
    accessToken: string;
    linkRevision: number | null;
    signal: AbortSignal;
    isCoordinatorCurrent: (jobId: string, grantId: string) => Promise<boolean>;
  },
  clock: () => Date,
): Promise<Promotion> {
  const jobId = identifier.safeParse(input.jobId);
  const grantId = identifier.safeParse(input.grantId);
  if (
    !jobId.success ||
    !grantId.success ||
    !Number.isSafeInteger(input.deadlineMs)
  )
    return { status: "unavailable" };
  const startedAt = new Date(input.deadlineMs - 60_000);
  const executionUntil = new Date(input.deadlineMs);
  const requestedAt = clock();
  if (!(requestedAt >= startedAt && requestedAt < executionUntil))
    return { status: "unavailable" };
  const active = async () =>
    !input.signal.aborted &&
    (await input
      .isCoordinatorCurrent(jobId.data, grantId.data)
      .catch(() => false)) &&
    !input.signal.aborted;
  if (!(await active())) return { status: "unavailable" };
  const promoted = await runAgendaMutation<Promotion>(
    prisma,
    async (tx, admit) => {
      const actor = await authenticateAccessToken(tx, input.accessToken, clock);
      if (!actor) return { status: "unavailable" };
      const [scope] = await tx.$queryRaw<Array<{ owner_id: string }>>`
      SELECT owner_id FROM ml_jobs WHERE id = ${jobId.data}::uuid
        AND user_id = ${actor.userId}::uuid AND session_id = ${actor.sessionId}::uuid
    `;
      if (!scope || !(await authorizedScope(tx, actor.userId, scope.owner_id)))
        return { status: "unavailable" };
      if (scope.owner_id !== actor.userId) {
        const [link] = await tx.$queryRaw<Array<{ revision: number }>>`
        SELECT revision FROM owner_assistant_links
        WHERE owner_id = ${scope.owner_id}::uuid AND assistant_id = ${actor.userId}::uuid
      `;
        if (!link || link.revision !== input.linkRevision)
          return { status: "unavailable" };
      } else if (input.linkRevision !== null) {
        return { status: "unavailable" };
      }
      const [coordinator] = await tx.$queryRaw<
        Array<{ generation: bigint; active_job_id: string | null }>
      >`SELECT generation, active_job_id FROM ml_coordinator WHERE singleton = TRUE FOR UPDATE`;
      if (!coordinator || coordinator.active_job_id !== null)
        return { status: "unavailable" };
      const [job] = await tx.$queryRaw<Array<{ kind: "NLU" | "STT" }>>`
      SELECT kind FROM ml_jobs WHERE id = ${jobId.data}::uuid AND status = 'WAITING'
        AND user_id = ${actor.userId}::uuid AND session_id = ${actor.sessionId}::uuid
        AND owner_id = ${scope.owner_id}::uuid AND admitted_at <= ${startedAt}
        AND wait_until > ${startedAt} FOR UPDATE
    `;
      const now = clock();
      const current = await authenticateAccessToken(
        tx,
        input.accessToken,
        clock,
      );
      if (
        !job ||
        current?.sessionId !== actor.sessionId ||
        !(now >= startedAt && now < executionUntil)
      )
        return { status: "unavailable" };
      await admit();
      if (!(await active())) return { status: "unavailable" };
      const generation = coordinator.generation + 1n;
      const executionToken = generateOpaqueToken();
      const digest = digestOpaqueToken(executionToken);
      await tx.$executeRaw`
      UPDATE ml_jobs SET status = 'RUNNING', started_at = ${startedAt},
        execution_until = ${executionUntil}, generation = ${generation}, execution_digest = ${digest}
      WHERE id = ${jobId.data}::uuid
    `;
      await tx.$executeRaw`
      UPDATE ml_coordinator SET generation = ${generation}, active_job_id = ${jobId.data}::uuid
      WHERE singleton = TRUE
    `;
      return {
        status: "running",
        kind: job.kind,
        dispatch: {
          jobId: jobId.data,
          generation,
          executionToken,
          signal: input.signal,
          actorId: actor.userId,
          ownerId: scope.owner_id,
          sessionId: actor.sessionId,
          linkRevision: input.linkRevision,
          isCoordinatorCurrent: active,
        },
      };
    },
  );
  return promoted.status === "running" && (await active())
    ? promoted
    : { status: "unavailable" };
}

/** The worker host calls this only after the process has actually stopped.
 * Release the Redis grant only after the durable fence reports completion. */
export async function finishStoppedMlGrant(
  prisma: PrismaClient,
  grant: Pick<Dispatch, "jobId" | "generation" | "executionToken">,
  outcome: "succeeded" | "failed",
  clock: () => Date,
) {
  const digest = digestOpaqueToken(grant.executionToken);
  const result = await runAgendaMutation<
    | { status: "finished" }
    | { status: "state-conflict"; outcome: "stale" | "finished" }
  >(prisma, async (tx, admit) => {
    const [coordinator] = await tx.$queryRaw<
      Array<{ generation: bigint; active_job_id: string | null }>
    >`SELECT generation, active_job_id FROM ml_coordinator WHERE singleton = TRUE FOR UPDATE`;
    if (coordinator?.generation !== grant.generation)
      return { status: "state-conflict", outcome: "stale" };
    const [job] = await tx.$queryRaw<
      Array<{ status: string; execution_until: Date }>
    >`
        SELECT status, execution_until FROM ml_jobs WHERE id = ${grant.jobId}::uuid
          AND generation = ${grant.generation} AND execution_digest = ${digest} FOR UPDATE
      `;
    if (!job) return { status: "state-conflict", outcome: "stale" };
    if (
      coordinator.active_job_id === null &&
      ["CANCELLED", "EXPIRED", "SUCCEEDED", "FAILED"].includes(job.status)
    )
      return { status: "state-conflict", outcome: "finished" };
    if (
      coordinator.active_job_id !== grant.jobId ||
      !["CANCEL_REQUESTED", "STOP_REQUIRED", "RUNNING"].includes(job.status)
    )
      return { status: "state-conflict", outcome: "stale" };

    await admit();
    const now = clock();
    const expired =
      job.status === "STOP_REQUIRED" || job.execution_until <= now;
    const status =
      job.status === "CANCEL_REQUESTED"
        ? "CANCELLED"
        : expired
          ? "EXPIRED"
          : outcome === "succeeded"
            ? "SUCCEEDED"
            : "FAILED";
    await tx.$executeRaw`
        UPDATE ml_jobs SET status = ${status}, terminal_at = ${now} WHERE id = ${grant.jobId}::uuid
      `;
    await tx.$executeRaw`UPDATE ml_coordinator SET active_job_id = NULL WHERE singleton = TRUE`;
    return { status: "finished" };
  });
  return result.status === "state-conflict"
    ? { status: result.outcome }
    : result;
}
