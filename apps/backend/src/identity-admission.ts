import { createHmac, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { canonicalLoginIp } from "./login-issuance-quota.js";
import type { LoginStartDependencies } from "./login-start.js";
import type { LoginResendDependencies } from "./login-resend.js";
import type { RecoveryReauthDependencies } from "./recovery-reauth.js";
import type { RegistrationServiceDependencies } from "./registration-service.js";
import type { AssistantInvitationDependencies } from "./assistant-invitations.js";

type Window = { limit: number; windowMs: number };
type Policy = {
  identity: readonly Window[];
  ip: readonly Window[];
  global: readonly Window[];
};
type Operation =
  | "login-start"
  | "login-resend"
  | "recovery-start"
  | "recovery-resend"
  | "registration-start"
  | "registration-resend"
  | "registration-verify";
export type IdentityAdmissionPolicies = Record<Operation, Policy> & {
  "invitation-issue": {
    owner: readonly Window[];
    recipient: readonly Window[];
    global: readonly Window[];
  };
};
const uuid = z.uuid().transform((value) => value.toLowerCase());

/** Supplies extra admission controls, not the separate mandated issuance quotas. */
export function createIdentityAdmission({
  prisma,
  hmacKey,
  policies,
}: {
  prisma: PrismaClient;
  hmacKey: Uint8Array;
  policies: IdentityAdmissionPolicies;
}): {
  reserveLogin: LoginStartDependencies["reserveAdmission"];
  admitLoginResend: LoginResendDependencies["admit"];
  admitRecovery: RecoveryReauthDependencies["admit"];
  admitPasswordReset: import("./email-password-reset.js").ResetAdmission;
  admitRegistration: RegistrationServiceDependencies["admit"];
  admitInvitation: AssistantInvitationDependencies["admit"];
} {
  if (!(hmacKey instanceof Uint8Array) || hmacKey.byteLength < 32)
    throw new TypeError("Admission key unavailable");
  const key = Buffer.from(hmacKey);
  const operations: readonly Operation[] = [
    "login-start",
    "login-resend",
    "recovery-start",
    "recovery-resend",
    "registration-start",
    "registration-resend",
    "registration-verify",
  ];
  const validated = {} as Record<Operation, Policy>;
  for (const operation of operations) {
    const source = policies?.[operation];
    const copy = {} as { identity: Window[]; ip: Window[]; global: Window[] };
    for (const scope of ["identity", "ip", "global"] as const) {
      const windows = source?.[scope];
      if (
        !Array.isArray(windows) ||
        windows.length === 0 ||
        windows.some(
          (w) =>
            !Number.isSafeInteger(w.limit) ||
            w.limit < 1 ||
            !Number.isSafeInteger(w.windowMs) ||
            w.windowMs < 1 ||
            w.windowMs > 2147483647,
        )
      ) {
        throw new TypeError("Admission policy unavailable");
      }
      copy[scope] = windows.map((w) => ({
        limit: w.limit,
        windowMs: w.windowMs,
      }));
    }
    validated[operation] = copy;
  }
  const invitationPolicy = {} as {
    owner: Window[];
    recipient: Window[];
    global: Window[];
  };
  for (const scope of ["owner", "recipient", "global"] as const) {
    const windows = policies?.["invitation-issue"]?.[scope];
    if (
      !Array.isArray(windows) ||
      !windows.length ||
      windows.some(
        (w) =>
          !Number.isSafeInteger(w.limit) ||
          w.limit < 1 ||
          !Number.isSafeInteger(w.windowMs) ||
          w.windowMs < 1 ||
          w.windowMs > 2147483647,
      )
    )
      throw new TypeError("Admission policy unavailable");
    invitationPolicy[scope] = windows.map((w) => ({
      limit: w.limit,
      windowMs: w.windowMs,
    }));
  }
  const digest = (parts: readonly string[]) =>
    createHmac("sha256", key)
      .update(JSON.stringify(["agenda-identity-admission-v1", ...parts]))
      .digest("hex");
  async function admit(
    operation: Operation,
    identity: string,
    address: string,
    retry?: { challenge: string; request: string },
  ): Promise<boolean> {
    const ip = canonicalLoginIp(address);
    if (!ip || !identity) return false;
    const requestDigest = retry
      ? digest(["request", operation, retry.challenge, retry.request])
      : null;
    const fingerprint = requestDigest
      ? digest(["fingerprint", operation, identity, ip])
      : null;
    const policy = validated[operation];
    const buckets = [
      {
        id: digest(["bucket", operation, "identity", identity]),
        windows: policy.identity,
      },
      { id: digest(["bucket", operation, "ip", ip]), windows: policy.ip },
      { id: digest(["bucket", operation, "global"]), windows: policy.global },
    ];
    const locks = [
      ...buckets.map((b) => b.id),
      ...(requestDigest ? [digest(["receipt-lock", requestDigest])] : []),
    ].sort();
    try {
      return await prisma.$transaction(async (tx) => {
        for (const lock of locks) {
          await tx.$executeRaw`INSERT INTO identity_admission_locks (bucket_digest) VALUES (${lock}) ON CONFLICT DO NOTHING`;
          await tx.$queryRaw`SELECT bucket_digest FROM identity_admission_locks WHERE bucket_digest = ${lock} FOR UPDATE`;
        }
        if (requestDigest) {
          const [prior] = await tx.$queryRaw<
            Array<{ fingerprint: string }>
          >`SELECT fingerprint FROM identity_admission_receipts WHERE request_digest = ${requestDigest}`;
          if (prior) return prior.fingerprint === fingerprint;
        }
        const [time] = await tx.$queryRaw<
          Array<{ now: Date }>
        >`SELECT clock_timestamp() AS now`;
        if (!time || !Number.isFinite(time.now.getTime())) return false;
        for (const bucket of buckets) {
          for (const window of bucket.windows) {
            const boundary = new Date(time.now.getTime() - window.windowMs);
            const [count] = await tx.$queryRaw<Array<{ count: number }>>`
              SELECT count(*)::int AS count FROM identity_admission_events WHERE bucket_digest = ${bucket.id} AND occurred_at > ${boundary}
            `;
            if (!count || count.count >= window.limit) return false;
          }
        }
        for (const bucket of buckets)
          await tx.$executeRaw`
          INSERT INTO identity_admission_events (id, bucket_digest, occurred_at) VALUES (${randomUUID()}::uuid, ${bucket.id}, ${time.now})
        `;
        if (requestDigest && fingerprint)
          await tx.$executeRaw`
          INSERT INTO identity_admission_receipts (request_digest, fingerprint, occurred_at) VALUES (${requestDigest}, ${fingerprint}, ${time.now})
        `;
        return true;
      });
    } catch {
      return false;
    }
  }
  const emailKey = (identity: { localPart: string; domainAscii: string }) =>
    JSON.stringify([identity.localPart, identity.domainAscii]);
  return {
    reserveLogin: ({ identity, ip }) =>
      admit("login-start", emailKey(identity), ip),
    admitRegistration: ({ identity, ip, operation }) =>
      admit(operation, emailKey(identity), ip),
    admitInvitation: async ({ ownerId, identity }) => {
      const owner = uuid.safeParse(ownerId);
      if (!owner.success) return false;
      const buckets = [
        {
          id: digest(["bucket", "invitation-issue", "owner", owner.data]),
          windows: invitationPolicy.owner,
        },
        {
          id: digest([
            "bucket",
            "invitation-issue",
            "recipient",
            emailKey(identity),
          ]),
          windows: invitationPolicy.recipient,
        },
        {
          id: digest(["bucket", "invitation-issue", "global"]),
          windows: invitationPolicy.global,
        },
      ];
      try {
        return await prisma.$transaction(async (tx) => {
          for (const id of buckets.map((bucket) => bucket.id).sort()) {
            await tx.$executeRaw`INSERT INTO identity_admission_locks (bucket_digest) VALUES (${id}) ON CONFLICT DO NOTHING`;
            await tx.$queryRaw`SELECT bucket_digest FROM identity_admission_locks WHERE bucket_digest = ${id} FOR UPDATE`;
          }
          const [time] = await tx.$queryRaw<
            Array<{ now: Date }>
          >`SELECT clock_timestamp() AS now`;
          if (!time || !Number.isFinite(time.now.getTime())) return false;
          for (const bucket of buckets)
            for (const window of bucket.windows) {
              const boundary = new Date(time.now.getTime() - window.windowMs);
              const [count] = await tx.$queryRaw<Array<{ count: number }>>`
              SELECT count(*)::int AS count FROM identity_admission_events WHERE bucket_digest = ${bucket.id} AND occurred_at > ${boundary}
            `;
              if (!count || count.count >= window.limit) return false;
            }
          for (const bucket of buckets)
            await tx.$executeRaw`INSERT INTO identity_admission_events (id, bucket_digest, occurred_at) VALUES (${randomUUID()}::uuid, ${bucket.id}, ${time.now})`;
          return true;
        });
      } catch {
        return false;
      }
    },
    admitLoginResend: ({ identity, ip, challengeId, requestId }) => {
      const challenge = uuid.safeParse(challengeId),
        request = uuid.safeParse(requestId);
      return challenge.success && request.success
        ? admit("login-resend", emailKey(identity), ip, {
            challenge: challenge.data,
            request: request.data,
          })
        : Promise.resolve(false);
    },
    admitPasswordReset: (identity, ip, operation) =>
      admit(
        operation === "start" ? "recovery-start" : "recovery-resend",
        "password-reset:" + emailKey(identity),
        ip,
      ),
    admitRecovery: (input) => {
      const user = uuid.safeParse(input.userId);
      if (!user.success) return Promise.resolve(false);
      if (input.operation === "start")
        return admit("recovery-start", user.data, input.ip);
      const challenge = uuid.safeParse(input.challengeId),
        request = uuid.safeParse(input.requestId);
      return challenge.success && request.success
        ? admit("recovery-resend", user.data, input.ip, {
            challenge: challenge.data,
            request: request.data,
          })
        : Promise.resolve(false);
    },
  };
}
