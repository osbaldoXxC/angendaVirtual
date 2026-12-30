import { createHmac, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import type { ApprovalChallengeDependencies } from "./approval-challenges.js";

type Window = { limit: number; windowMs: number };
type Policy = {
  user: readonly Window[];
  session: readonly Window[];
  global: readonly Window[];
};
export type ApprovalAdmissionPolicies = { start: Policy; resend: Policy };
const id = z.uuid().transform((value) => value.toLowerCase());

/** Additional durable admission; no rate limits are inferred or defaulted. */
export function createApprovalAdmission({
  prisma,
  hmacKey,
  policies,
}: {
  prisma: PrismaClient;
  hmacKey: Uint8Array;
  policies: ApprovalAdmissionPolicies;
}): ApprovalChallengeDependencies["admit"] {
  if (!(hmacKey instanceof Uint8Array) || hmacKey.byteLength < 32)
    throw new TypeError("Approval admission key unavailable");
  const configured = {} as Record<"start" | "resend", Policy>;
  for (const operation of ["start", "resend"] as const) {
    const policy = {} as {
      user: Window[];
      session: Window[];
      global: Window[];
    };
    for (const scope of ["user", "session", "global"] as const) {
      const windows = policies?.[operation]?.[scope];
      if (
        !Array.isArray(windows) ||
        windows.length === 0 ||
        windows.some(
          (window) =>
            !Number.isSafeInteger(window.limit) ||
            window.limit < 1 ||
            !Number.isSafeInteger(window.windowMs) ||
            window.windowMs < 1 ||
            window.windowMs > 2147483647,
        )
      )
        throw new TypeError("Approval admission policy unavailable");
      policy[scope] = windows.map((window) => ({
        limit: window.limit,
        windowMs: window.windowMs,
      }));
    }
    configured[operation] = policy;
  }
  const key = Buffer.from(hmacKey);
  const digest = (parts: readonly string[]) =>
    createHmac("sha256", key)
      .update(JSON.stringify(["agenda-approval-admission-v1", ...parts]))
      .digest("hex");
  return async ({ userId, sessionId, operation }) => {
    const user = id.safeParse(userId),
      session = id.safeParse(sessionId);
    if (
      !user.success ||
      !session.success ||
      (operation !== "start" && operation !== "resend")
    )
      return false;
    const policy = configured[operation];
    const buckets = [
      { digest: digest([operation, "user", user.data]), windows: policy.user },
      {
        digest: digest([operation, "session", session.data]),
        windows: policy.session,
      },
      { digest: digest([operation, "global"]), windows: policy.global },
    ];
    try {
      return await prisma.$transaction(async (tx) => {
        for (const bucket of [...buckets].sort((a, b) =>
          a.digest < b.digest ? -1 : a.digest > b.digest ? 1 : 0,
        )) {
          await tx.$executeRaw`INSERT INTO identity_admission_locks (bucket_digest) VALUES (${bucket.digest}) ON CONFLICT DO NOTHING`;
          await tx.$queryRaw`SELECT bucket_digest FROM identity_admission_locks WHERE bucket_digest = ${bucket.digest} FOR UPDATE`;
        }
        const [time] = await tx.$queryRaw<
          Array<{ now: Date }>
        >`SELECT clock_timestamp() AS now`;
        if (!time || !Number.isFinite(time.now.getTime())) return false;
        for (const bucket of buckets)
          for (const window of bucket.windows) {
            const boundary = new Date(time.now.getTime() - window.windowMs);
            const [count] = await tx.$queryRaw<Array<{ count: number }>>`
            SELECT count(*)::int AS count FROM identity_admission_events WHERE bucket_digest = ${bucket.digest} AND occurred_at > ${boundary}`;
            if (!count || count.count >= window.limit) return false;
          }
        for (const bucket of buckets)
          await tx.$executeRaw`
          INSERT INTO identity_admission_events (id, bucket_digest, occurred_at) VALUES (${randomUUID()}::uuid, ${bucket.digest}, ${time.now})`;
        return true;
      });
    } catch {
      return false;
    }
  };
}
