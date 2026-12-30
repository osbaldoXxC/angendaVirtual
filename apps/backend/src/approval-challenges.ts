import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import {
  digestApprovalCode,
  generateApprovalCode,
  verifyApprovalCode,
} from "./approval-code.js";
import { authenticateAccessToken } from "./session-tokens.js";
import { mutateCollaboration } from "./collaboration-mutation.js";
import type { NormalizedEmailIdentity } from "./email-identity.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TTL = 180_000;
const WINDOW = 900_000;
const INTERVAL = 60_000;

type Mail = {
  identity: NormalizedEmailIdentity;
  code: string;
  expiresAt: Date;
  idempotencyKey: string;
};
export type ApprovalMutation = (
  tx: Prisma.TransactionClient,
  scope: {
    ownerId: string;
    sessionId: string;
    requestId: string;
    baseVersion: number;
  },
  clock: () => Date,
) => Promise<"applied" | "denied">;
export type ApprovalChallengeDependencies = {
  prisma: PrismaClient;
  clock: () => Date;
  hmacKey: Uint8Array;
  // A separate trusted admission policy must fail closed; global limits remain pending.
  admit: (input: {
    userId: string;
    sessionId: string;
    operation: "start" | "resend";
  }) => Promise<boolean>;
  provider: (mail: Mail) => Promise<"accepted">;
  // Trusted transaction-only mutation; never perform external delivery here.
  // Until a fully implemented request resolver is supplied, approval is closed.
  apply?: ApprovalMutation;
};
type Context = {
  userId: string;
  sessionId: string;
  identity: NormalizedEmailIdentity;
  version: number;
  requestExpiresAt: Date;
  appointmentStartsAt: Date;
};
class ApprovalAbort extends Error {}

/** Revalidate all authority under locks. NLU proposals are not yet supported. */
async function lockContext(
  tx: Prisma.TransactionClient,
  token: unknown,
  requestId: string,
  clock: () => Date,
): Promise<Context | null> {
  const actor = await authenticateAccessToken(tx, token, clock);
  if (!actor) return null;
  const [owner] = await tx.$queryRaw<
    Array<{ id: string }>
  >`SELECT id FROM users WHERE id = ${actor.userId}::uuid FOR UPDATE`;
  if (!owner) return null;
  const [scope] = await tx.$queryRaw<
    Array<{ appointment_id: string; requester_id: string }>
  >`
    SELECT appointment_id, requester_id FROM appointment_change_requests
    WHERE id = ${requestId}::uuid AND owner_id = ${actor.userId}::uuid
  `;
  if (!scope) return null;
  await tx.$queryRaw`SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE`;
  const [link] = await tx.$queryRaw<
    Array<{ status: string; revision: number }>
  >`
    SELECT status, revision FROM owner_assistant_links
    WHERE owner_id = ${actor.userId}::uuid AND assistant_id = ${scope.requester_id}::uuid FOR UPDATE
  `;
  const [appointment] = await tx.$queryRaw<
    Array<{
      version: number;
      visibility: string;
      starts_at: Date;
      cancelled_at: Date | null;
      deleted_at: Date | null;
      completed_at: Date | null;
    }>
  >`
    SELECT version, visibility, starts_at, cancelled_at, deleted_at, completed_at FROM timed_appointments
    WHERE id = ${scope.appointment_id}::uuid AND owner_id = ${actor.userId}::uuid AND agenda_viewer_allowed(viewer_links, owner_id, ${scope.requester_id}::uuid) FOR UPDATE
  `;
  const [request] = await tx.$queryRaw<
    Array<{
      status: string;
      expires_at: Date;
      base_version: number;
      link_revision: number;
    }>
  >`
    SELECT status, expires_at, base_version, link_revision FROM appointment_change_requests
    WHERE id = ${requestId}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE
  `;
  const [credential] = await tx.$queryRaw<
    Array<{ local_part: string; domain_ascii: string; verified_at: Date }>
  >`
    SELECT local_part, domain_ascii, verified_at FROM user_credentials WHERE user_id = ${actor.userId}::uuid FOR UPDATE
  `;
  const current = await authenticateAccessToken(tx, token, clock);
  const now = clock();
  if (
    !current ||
    current.sessionId !== actor.sessionId ||
    !credential ||
    credential.verified_at > now ||
    !link ||
    link.status !== "ACTIVE" ||
    !appointment ||
    appointment.visibility !== "SHARED" ||
    appointment.cancelled_at ||
    appointment.deleted_at ||
    appointment.completed_at ||
    appointment.starts_at <= now ||
    !request ||
    request.status !== "PENDING" ||
    request.expires_at <= now ||
    request.base_version !== appointment.version ||
    request.link_revision !== link.revision
  )
    return null;
  return {
    userId: actor.userId,
    sessionId: actor.sessionId,
    identity: {
      localPart: credential.local_part,
      domainAscii: credential.domain_ascii,
    },
    version: request.base_version,
    requestExpiresAt: request.expires_at,
    appointmentStartsAt: appointment.starts_at,
  };
}

/** Challenge transport and optional transaction-bound approval. No transferable proof is issued. */
export function createApprovalChallengeService(
  deps: ApprovalChallengeDependencies,
) {
  if (!(deps.hmacKey instanceof Uint8Array) || deps.hmacKey.byteLength < 32)
    throw new RangeError("APPROVAL key must contain at least 32 bytes");
  const key = Uint8Array.from(deps.hmacKey);
  async function send(mail: Mail): Promise<void> {
    try {
      await deps.provider(mail);
    } catch {
      /* Never log secrets or provider errors. */
    }
  }
  async function admit(
    context: Context,
    operation: "start" | "resend",
  ): Promise<boolean> {
    try {
      return (
        (await deps.admit({
          userId: context.userId,
          sessionId: context.sessionId,
          operation,
        })) === true
      );
    } catch {
      return false;
    }
  }
  return {
    async start(
      token: unknown,
      requestId: string,
      requestKey: string,
    ): Promise<
      | { status: "created" | "replayed"; challengeId: string }
      | { status: "expired" | "idempotency-conflict" }
      | null
    > {
      if (!UUID.test(requestId) || !UUID.test(requestKey)) return null;
      const result = await deps.prisma.$transaction(async (tx) => {
        const actor = await authenticateAccessToken(tx, token, deps.clock);
        if (!actor) return null;
        const [receipt] = await tx.$queryRaw<
          Array<{
            request_id: string;
            challenge_id: string;
            expires_at: Date;
            invalidated_at: Date | null;
            attempt_count: number;
            request_version: number;
          }>
        >`
          SELECT r.request_id, r.challenge_id, c.expires_at, c.invalidated_at, c.attempt_count, c.request_version
          FROM approval_start_receipts r JOIN approval_challenges c ON c.id = r.challenge_id AND c.session_id = r.session_id AND c.request_id = r.request_id
          WHERE r.session_id = ${actor.sessionId}::uuid AND r.request_key = ${requestKey}::uuid
        `;
        if (receipt && receipt.request_id !== requestId.toLowerCase()) {
          const current = await authenticateAccessToken(tx, token, deps.clock);
          return current?.sessionId === actor.sessionId
            ? { status: "idempotency-conflict" as const }
            : null;
        }
        const context = await lockContext(tx, token, requestId, deps.clock);
        if (!context || context.sessionId !== actor.sessionId) return null;
        if (receipt) {
          const current = await authenticateAccessToken(tx, token, deps.clock),
            now = deps.clock();
          if (!current || current.sessionId !== actor.sessionId) return null;
          if (
            receipt.invalidated_at ||
            receipt.attempt_count >= 5 ||
            receipt.expires_at <= now ||
            now >= context.requestExpiresAt ||
            now >= context.appointmentStartsAt ||
            receipt.request_version !== context.version
          )
            return { status: "expired" as const };
          return {
            status: "replayed" as const,
            challengeId: receipt.challenge_id,
          };
        }
        if (!(await admit(context, "start"))) return null;
        const current = await authenticateAccessToken(tx, token, deps.clock);
        if (!current || current.sessionId !== context.sessionId) return null;
        const now = deps.clock();
        if (
          now >= context.requestExpiresAt ||
          now >= context.appointmentStartsAt
        )
          return null;
        const active = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT c.id FROM approval_challenges c JOIN auth_sessions s ON s.id = c.session_id
          WHERE s.user_id = ${context.userId}::uuid AND c.request_id = ${requestId}::uuid
            AND c.invalidated_at IS NULL AND c.expires_at > ${now} LIMIT 1
        `;
        if (active.length) return null;
        const id = randomUUID(),
          code = generateApprovalCode(),
          expiresAt = new Date(now.getTime() + TTL);
        await tx.$executeRaw`
          INSERT INTO approval_challenges (id, session_id, request_id, request_version, code_digest, issued_at, expires_at)
          VALUES (${id}::uuid, ${context.sessionId}::uuid, ${requestId}::uuid, ${context.version}, ${digestApprovalCode(id, code, key)}, ${now}, ${expiresAt})
        `;
        await tx.$executeRaw`
          INSERT INTO approval_start_receipts (session_id, request_key, request_id, challenge_id, created_at)
          VALUES (${context.sessionId}::uuid, ${requestKey}::uuid, ${requestId}::uuid, ${id}::uuid, ${now})
        `;
        return {
          status: "created" as const,
          challengeId: id,
          mail: {
            identity: context.identity,
            code,
            expiresAt,
            idempotencyKey: id,
          },
        };
      });
      if (!result) return null;
      if (result.status === "created") await send(result.mail);
      return result.status === "created"
        ? { status: result.status, challengeId: result.challengeId }
        : result;
    },
    async resend(
      token: unknown,
      requestId: string,
      challengeId: string,
      requestKey: string,
    ): Promise<void> {
      if (
        ![requestId, challengeId, requestKey].every((value) => UUID.test(value))
      )
        return;
      const mail = await deps.prisma.$transaction(async (tx) => {
        const context = await lockContext(tx, token, requestId, deps.clock);
        if (!context || !(await admit(context, "resend"))) return null;
        const [challenge] = await tx.$queryRaw<
          Array<{
            code_digest: string;
            issued_at: Date;
            expires_at: Date;
            attempt_count: number;
            invalidated_at: Date | null;
            request_version: number;
          }>
        >`
          SELECT code_digest, issued_at, expires_at, attempt_count, invalidated_at, request_version
          FROM approval_challenges WHERE id = ${challengeId}::uuid AND session_id = ${context.sessionId}::uuid
            AND request_id = ${requestId}::uuid FOR UPDATE
        `;
        const current = await authenticateAccessToken(tx, token, deps.clock);
        if (!current || current.sessionId !== context.sessionId) return null;
        const now = deps.clock();
        if (
          !challenge ||
          challenge.invalidated_at ||
          challenge.attempt_count >= 5 ||
          challenge.expires_at <= now ||
          now >= context.requestExpiresAt ||
          now >= context.appointmentStartsAt ||
          challenge.request_version !== context.version ||
          now.getTime() - challenge.issued_at.getTime() < INTERVAL
        )
          return null;
        const duplicates = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM approval_resend_events WHERE challenge_id = ${challengeId}::uuid AND request_key = ${requestKey}::uuid
        `;
        if (duplicates.length) return null;
        const recent = await tx.$queryRaw<Array<{ reserved_at: Date }>>`
          SELECT e.reserved_at FROM approval_resend_events e
          JOIN approval_challenges c ON c.id = e.challenge_id JOIN auth_sessions s ON s.id = c.session_id
          WHERE s.user_id = ${context.userId}::uuid AND e.reserved_at > ${new Date(now.getTime() - WINDOW)}
          ORDER BY e.reserved_at DESC LIMIT 2
        `;
        if (
          recent.length >= 2 ||
          (recent[0] &&
            now.getTime() - recent[0].reserved_at.getTime() < INTERVAL)
        )
          return null;
        const id = randomUUID(),
          code = generateApprovalCode(),
          digest = digestApprovalCode(challengeId, code, key);
        if (digest === challenge.code_digest) return null;
        const expiresAt = new Date(now.getTime() + TTL);
        await tx.$executeRaw`INSERT INTO approval_resend_events (id, challenge_id, request_key, reserved_at) VALUES (${id}::uuid, ${challengeId}::uuid, ${requestKey}::uuid, ${now})`;
        await tx.$executeRaw`UPDATE approval_challenges SET code_digest = ${digest}, issued_at = ${now}, expires_at = ${expiresAt} WHERE id = ${challengeId}::uuid`;
        return {
          identity: context.identity,
          code,
          expiresAt,
          idempotencyKey: id,
        };
      });
      if (mail) await send(mail);
    },
    async check(
      token: unknown,
      requestId: string,
      challengeId: string,
      code: unknown,
    ): Promise<"denied" | "proof-unavailable"> {
      if (!UUID.test(requestId) || !UUID.test(challengeId)) return "denied";
      return deps.prisma.$transaction(async (tx) => {
        const context = await lockContext(tx, token, requestId, deps.clock);
        if (!context) return "denied";
        const [challenge] = await tx.$queryRaw<
          Array<{
            code_digest: string;
            issued_at: Date;
            expires_at: Date;
            attempt_count: number;
            invalidated_at: Date | null;
            request_version: number;
          }>
        >`
          SELECT code_digest, issued_at, expires_at, attempt_count, invalidated_at, request_version
          FROM approval_challenges WHERE id = ${challengeId}::uuid AND session_id = ${context.sessionId}::uuid
            AND request_id = ${requestId}::uuid FOR UPDATE
        `;
        const current = await authenticateAccessToken(tx, token, deps.clock);
        if (!current || current.sessionId !== context.sessionId)
          return "denied";
        const now = deps.clock();
        if (
          !challenge ||
          challenge.invalidated_at ||
          challenge.attempt_count >= 5 ||
          now < challenge.issued_at ||
          now >= challenge.expires_at ||
          challenge.request_version !== context.version
        )
          return "denied";
        if (
          !verifyApprovalCode(challengeId, code, challenge.code_digest, key)
        ) {
          await tx.$executeRaw`UPDATE approval_challenges SET attempt_count = attempt_count + 1 WHERE id = ${challengeId}::uuid`;
          return "denied";
        }
        // P46 leaves the proof lifetime unspecified. Do not consume the OTP,
        // issue any proof, or approve the request until that rule is approved.
        return "proof-unavailable";
      });
    },
    /** Direct OTP approval: no transferable proof is issued. The request
     * mutation and one-use consumption must commit in the same transaction. */
    async approve(
      token: unknown,
      requestId: string,
      challengeId: string,
      requestKey: string,
      code: unknown,
    ): Promise<
      "denied" | "unavailable" | "applied" | "replayed" | "idempotency-conflict"
    > {
      if (
        ![requestId, challengeId, requestKey].every((value) => UUID.test(value))
      )
        return "denied";
      const apply = deps.apply;
      if (!apply) return "unavailable";
      try {
        const result = await mutateCollaboration(
          deps.prisma,
          async (tx, admitWrite) => {
            const actor = await authenticateAccessToken(tx, token, deps.clock);
            if (!actor) throw new ApprovalAbort();
            const [receipt] = await tx.$queryRaw<
              Array<{
                request_id: string;
                challenge_id: string;
                code_digest: string;
              }>
            >`
            SELECT request_id, challenge_id, code_digest FROM approval_receipts
            WHERE owner_id = ${actor.userId}::uuid AND session_id = ${actor.sessionId}::uuid AND request_key = ${requestKey}::uuid
          `;
            if (receipt) {
              const current = await authenticateAccessToken(
                tx,
                token,
                deps.clock,
              );
              if (!current || current.sessionId !== actor.sessionId)
                throw new ApprovalAbort();
              await admitWrite();
              return receipt.request_id === requestId.toLowerCase() &&
                receipt.challenge_id === challengeId.toLowerCase() &&
                verifyApprovalCode(challengeId, code, receipt.code_digest, key)
                ? { status: "replayed" as const }
                : { status: "idempotency-conflict" as const };
            }
            const context = await lockContext(tx, token, requestId, deps.clock);
            if (!context || context.sessionId !== actor.sessionId)
              throw new ApprovalAbort();
            await admitWrite();
            const [challenge] = await tx.$queryRaw<
              Array<{
                code_digest: string;
                issued_at: Date;
                expires_at: Date;
                attempt_count: number;
                invalidated_at: Date | null;
                request_version: number;
              }>
            >`
            SELECT code_digest, issued_at, expires_at, attempt_count, invalidated_at, request_version
            FROM approval_challenges WHERE id = ${challengeId}::uuid AND session_id = ${context.sessionId}::uuid
              AND request_id = ${requestId}::uuid FOR UPDATE
          `;
            const current = await authenticateAccessToken(
                tx,
                token,
                deps.clock,
              ),
              now = deps.clock();
            if (
              !current ||
              current.sessionId !== context.sessionId ||
              !challenge ||
              challenge.invalidated_at ||
              challenge.attempt_count >= 5 ||
              now < challenge.issued_at ||
              now >= challenge.expires_at ||
              challenge.request_version !== context.version
            )
              throw new ApprovalAbort();
            if (
              !verifyApprovalCode(challengeId, code, challenge.code_digest, key)
            ) {
              await tx.$executeRaw`UPDATE approval_challenges SET attempt_count = attempt_count + 1 WHERE id = ${challengeId}::uuid`;
              // A wrong code must consume an attempt even though approval is denied.
              return { status: "approval-attempt-recorded" as const };
            }
            const outcome = await apply(
              tx,
              {
                ownerId: context.userId,
                sessionId: context.sessionId,
                requestId: requestId.toLowerCase(),
                baseVersion: context.version,
              },
              deps.clock,
            );
            // A denied mutation may have made partial writes. Roll back the entire
            // transaction, including the tentative approval, on any such result.
            if (outcome !== "applied") throw new ApprovalAbort();
            const finalActor = await authenticateAccessToken(
                tx,
                token,
                deps.clock,
              ),
              committedAt = deps.clock();
            const [appliedAppointment] = await tx.$queryRaw<
              Array<{ starts_at: Date }>
            >`
              SELECT a.starts_at FROM timed_appointments a
              JOIN appointment_change_requests r ON r.appointment_id = a.id AND r.owner_id = a.owner_id
              WHERE r.id = ${requestId}::uuid AND r.owner_id = ${context.userId}::uuid
            `;
            if (
              !appliedAppointment ||
              committedAt >= appliedAppointment.starts_at ||
              !finalActor ||
              finalActor.sessionId !== context.sessionId ||
              committedAt < challenge.issued_at ||
              committedAt >= challenge.expires_at ||
              committedAt >= context.requestExpiresAt ||
              committedAt >= context.appointmentStartsAt
            )
              throw new ApprovalAbort();
            await tx.$executeRaw`UPDATE approval_challenges SET invalidated_at = ${committedAt} WHERE id = ${challengeId}::uuid`;
            await tx.$executeRaw`
            INSERT INTO approval_receipts (owner_id, session_id, request_key, request_id, challenge_id, code_digest, applied_at)
            VALUES (${context.userId}::uuid, ${context.sessionId}::uuid, ${requestKey}::uuid, ${requestId}::uuid,
              ${challengeId}::uuid, ${challenge.code_digest}, ${committedAt})
          `;
            return { status: "applied" as const };
          },
        );
        return result.status === "approval-attempt-recorded"
          ? "denied"
          : result.status;
      } catch (error) {
        if (error instanceof ApprovalAbort) return "denied";
        throw error;
      }
    },
  };
}
