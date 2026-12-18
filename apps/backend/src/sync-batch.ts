import { z } from "zod";
import { changeRequestPatchSchema } from "./change-request-patch.js";
import { timedAppointmentInputSchema } from "./timed-appointment-service.js";

const uuid = z.uuid().transform((value) => value.toLowerCase());
const version = z.number().int().positive().max(2147483646);
const confirmationTokenPattern = /^[0-9a-f]{64}$/;
const text = z
  .string()
  .max(4096)
  .refine((value) => value.trim().length > 0);
const common = {
  opId: uuid,
  dependsOn: z.array(uuid).default([]),
};

const createTimedPayload = timedAppointmentInputSchema.omit({
  requestKey: true,
});
const editTimedPayload = z.strictObject({
  appointmentId: uuid,
  baseVersion: version,
  title: z.string().trim().min(1).max(4096),
  reason: z.string().trim().min(1).max(4096),
  place: z.string().trim().min(1).max(4096),
  address: z.string().trim().min(1).max(4096).optional(),
  modality: z.enum(["IN_PERSON", "VIRTUAL", "PHONE", "CUSTOM"]),
  customModalityId: uuid.optional(),
  meetingLink: z.string().trim().min(1).max(4096).nullable().optional(),
  phoneNumber: z.string().trim().min(1).max(4096).nullable().optional(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]),
  visibility: z.enum(["PRIVATE", "SHARED"]),
  timeZone: z.string().trim().min(1).max(4096),
  startsAt: z
    .string()
    .regex(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/,
    ),
  endsAt: z
    .string()
    .regex(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/,
    )
    .optional(),
  discardReminders: z.literal(true).optional(),
  overlapConfirmation: z.string().regex(confirmationTokenPattern).optional(),
});

const syncOperationSchema = z.discriminatedUnion("action", [
  z.strictObject({
    ...common,
    action: z.literal("createTimed"),
    payload: createTimedPayload,
  }),
  z.strictObject({
    ...common,
    action: z.literal("editTimed"),
    payload: editTimedPayload,
  }),
  z.strictObject({
    ...common,
    action: z.literal("cancelTimed"),
    payload: z.strictObject({
      appointmentId: uuid,
      baseVersion: version,
      confirmed: z.literal(true),
    }),
  }),
  z.strictObject({
    ...common,
    action: z.literal("deleteTimed"),
    payload: z.strictObject({
      appointmentId: uuid,
      baseVersion: version,
      confirmed: z.literal(true),
      impactToken: z
        .string()
        .regex(/^[0-9a-f]{64}$/)
        .optional(),
    }),
  }),
  z.strictObject({
    ...common,
    action: z.literal("createComment"),
    payload: z.strictObject({
      appointmentId: uuid,
      appointmentVersion: version,
      text,
    }),
  }),
  z.strictObject({
    ...common,
    action: z.literal("editComment"),
    payload: z.strictObject({
      appointmentId: uuid,
      commentId: uuid,
      appointmentVersion: version,
      commentVersion: version,
      text,
    }),
  }),
  z.strictObject({
    ...common,
    action: z.literal("acknowledgeAssignment"),
    payload: z.strictObject({ assignmentId: uuid, revision: version }),
  }),
  z.strictObject({
    ...common,
    action: z.literal("completeAssignment"),
    payload: z.strictObject({
      assignmentId: uuid,
      revision: version,
      confirmed: z.literal(true),
    }),
  }),
  z.strictObject({
    ...common,
    action: z.literal("requestChange"),
    payload: z.strictObject({
      appointmentId: uuid,
      baseVersion: version,
      patch: changeRequestPatchSchema,
    }),
  }),
  // An offline approval is never applied. It is surfaced as blocked so the
  // client can return to the normal online owner/OTP flow.
  z.strictObject({
    ...common,
    action: z.literal("prepareApproval"),
    payload: z.record(z.string(), z.unknown()),
  }),
  z.strictObject({
    ...common,
    action: z.literal("prepareDelegation"),
    payload: z.record(z.string(), z.unknown()),
  }),
]);

const syncBatchSchema = z.strictObject({
  operations: z.array(syncOperationSchema).min(1),
});

export type SyncOperation = z.output<typeof syncOperationSchema>;
export type SyncResultStatus =
  "applied" | "replayed" | "conflict" | "rejected" | "blocked" | "unavailable";
export type SyncOperationResult = {
  opId: string;
  status: SyncResultStatus;
  code?: string;
  resultId?: string;
  version?: number;
  expiresAt?: string;
  overlapConfirmation?: string;
};

export type AuthoritativeSyncResult = {
  status: string;
  appointmentId?: string;
  requestId?: string;
  id?: string;
  version?: number;
  revision?: number;
  expiresAt?: Date | string;
  confirmationToken?: string;
};

export type SyncBatchResult =
  | { status: "invalid"; results: [] }
  | {
      status: "complete" | "authorization-lost" | "unavailable";
      results: SyncOperationResult[];
    };

/**
 * Candidate for POST /sync/operations. Operation IDs are idempotency keys only;
 * services remain responsible for authentication, authorization, RPO, versions,
 * and their own database transactions. Dependencies may reference only earlier
 * operations, which makes execution order explicit and the dependency graph
 * acyclic without imposing a batch-size limit.
 */
export function parseSyncBatch(
  value: unknown,
): { operations: SyncOperation[] } | null {
  const parsed = syncBatchSchema.safeParse(value);
  if (!parsed.success) return null;

  const seen = new Set<string>();
  for (const operation of parsed.data.operations) {
    if (
      seen.has(operation.opId) ||
      new Set(operation.dependsOn).size !== operation.dependsOn.length ||
      operation.dependsOn.some(
        (dependency) => !seen.has(dependency) || dependency === operation.opId,
      )
    )
      return null;
    seen.add(operation.opId);
  }
  return parsed.data;
}

function resultFor(
  operation: SyncOperation,
  result: AuthoritativeSyncResult,
): SyncOperationResult {
  const resultId = result.appointmentId ?? result.requestId ?? result.id;
  const version = result.version ?? result.revision;
  const expiresAt =
    result.expiresAt instanceof Date
      ? result.expiresAt.toISOString()
      : result.expiresAt;
  const optional = {
    ...(typeof resultId === "string" ? { resultId } : {}),
    ...(Number.isSafeInteger(version) ? { version } : {}),
    ...(typeof expiresAt === "string" ? { expiresAt } : {}),
  };

  switch (result.status) {
    case "created":
    case "applied":
    case "completed":
    case "acknowledged":
    case "resolved":
      return { opId: operation.opId, status: "applied", ...optional };
    case "replayed":
    case "resolution-replayed":
      return { opId: operation.opId, status: "replayed", ...optional };
    case "version-conflict":
      return {
        opId: operation.opId,
        status: "conflict",
        code: "VERSION_CONFLICT",
      };
    case "state-conflict":
    case "expired":
      return {
        opId: operation.opId,
        status: "conflict",
        code: "STATE_CONFLICT",
      };
    case "idempotency-conflict":
      return {
        opId: operation.opId,
        status: "conflict",
        code: "IDEMPOTENCY_CONFLICT",
      };
    case "overlap":
      if (
        (operation.action !== "createTimed" &&
          operation.action !== "editTimed") ||
        typeof result.confirmationToken !== "string" ||
        !confirmationTokenPattern.test(result.confirmationToken)
      ) {
        return {
          opId: operation.opId,
          status: "unavailable",
          code: "NOT_APPLIED_OR_UNKNOWN",
        };
      }
      return {
        opId: operation.opId,
        status: "conflict",
        code: "RECONFIRMATION_REQUIRED",
        overlapConfirmation: result.confirmationToken,
      };
    case "unauthorized":
      return {
        opId: operation.opId,
        status: "unavailable",
        code: "AUTHORIZATION_LOST",
      };
    case "unavailable":
      return {
        opId: operation.opId,
        status: "unavailable",
        code: "NOT_APPLIED_OR_UNKNOWN",
      };
    case "not-found":
      return {
        opId: operation.opId,
        status: "rejected",
        code: "NOT_AVAILABLE",
      };
    case "invalid":
      return {
        opId: operation.opId,
        status: "rejected",
        code: "INVALID_OPERATION",
      };
    case "calendar-not-found":
    case "category-not-found":
      return {
        opId: operation.opId,
        status: "rejected",
        code: "NOT_AVAILABLE",
      };
    default:
      return {
        opId: operation.opId,
        status: "unavailable",
        code: "UNKNOWN_RESULT",
      };
  }
}

/** Process each operation through its authoritative service in input order. */
export async function executeSyncBatch(
  value: unknown,
  execute: (operation: SyncOperation) => Promise<AuthoritativeSyncResult>,
): Promise<SyncBatchResult> {
  const batch = parseSyncBatch(value);
  if (!batch) return { status: "invalid", results: [] };

  const outcomes = new Map<string, SyncOperationResult>();
  const results: SyncOperationResult[] = [];
  for (const operation of batch.operations) {
    if (
      operation.dependsOn.some((dependency) => {
        const status = outcomes.get(dependency)?.status;
        return status !== "applied" && status !== "replayed";
      })
    ) {
      const blocked = {
        opId: operation.opId,
        status: "blocked" as const,
        code: "DEPENDENCY_NOT_APPLIED",
      };
      outcomes.set(operation.opId, blocked);
      results.push(blocked);
      continue;
    }

    if (
      operation.action === "prepareApproval" ||
      operation.action === "prepareDelegation"
    ) {
      const blocked = {
        opId: operation.opId,
        status: "blocked" as const,
        code:
          operation.action === "prepareApproval"
            ? "ONLINE_APPROVAL_REQUIRED"
            : "UNSUPPORTED_OPERATION",
      };
      outcomes.set(operation.opId, blocked);
      results.push(blocked);
      continue;
    }

    let raw: AuthoritativeSyncResult;
    try {
      raw = await execute(operation);
    } catch {
      raw = { status: "unavailable" };
    }
    const item = resultFor(operation, raw);
    outcomes.set(operation.opId, item);
    results.push(item);

    if (raw.status === "unauthorized")
      return { status: "authorization-lost", results };
    if (item.status === "unavailable") {
      for (const pending of batch.operations.slice(results.length)) {
        const blocked = {
          opId: pending.opId,
          status: "blocked" as const,
          code: "BATCH_STOPPED",
        };
        outcomes.set(pending.opId, blocked);
        results.push(blocked);
      }
      return { status: "unavailable", results };
    }
  }
  return { status: "complete", results };
}
