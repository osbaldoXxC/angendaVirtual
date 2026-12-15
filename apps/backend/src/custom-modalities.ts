import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";
import { civilSeriesReferenceMightBeActive } from "./civil-series-reference.js";
const uuid = z.uuid().transform((v) => v.toLowerCase()),
  name = z.string().trim().min(1).max(256);
const create = z.strictObject({ requestKey: uuid, name });
const edit = z.strictObject({
  requestKey: uuid,
  name,
  baseVersion: z.number().int().positive().max(2147483646),
  confirmed: z.literal(true),
});
const retire = z.strictObject({
  requestKey: uuid,
  baseVersion: z.number().int().positive().max(2147483646),
  confirmed: z.literal(true),
});
type Result =
  | {
      status:
        | "invalid"
        | "unauthorized"
        | "not-found"
        | "unavailable"
        | "version-conflict"
        | "state-conflict"
        | "name-conflict"
        | "idempotency-conflict";
    }
  | { status: "applied" | "replayed"; id: string; version: number };
/** Catalog operations preserve appointment snapshots and check current references before retirement. */
export async function mutateCustomModality(
  prisma: PrismaClient,
  token: unknown,
  ownerId: string | null,
  modalityId: string | null,
  operation: "CREATE" | "EDIT" | "RETIRE",
  body: unknown,
  clock: () => Date,
): Promise<Result> {
  const owner = ownerId === null ? null : uuid.safeParse(ownerId),
    id = modalityId === null ? null : uuid.safeParse(modalityId);
  const parsed = (
    operation === "CREATE" ? create : operation === "EDIT" ? edit : retire
  ).safeParse(body);
  if (
    (owner && !owner.success) ||
    (operation !== "CREATE" && (!id || !id.success)) ||
    !parsed.success
  )
    return { status: "invalid" };
  const input = parsed.data;
  return prisma.$transaction(async (tx): Promise<Result> => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" };
    const ownerValue = owner?.success ? owner.data : actor.userId;
    const [calendar] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM calendars WHERE owner_id = ${ownerValue}::uuid FOR UPDATE`;
    if (!calendar) return { status: "not-found" };
    let linkRevision: number | null = null;
    if (actor.userId !== ownerValue) {
      const [link] = await tx.$queryRaw<
        Array<{ status: string; revision: number }>
      >`SELECT status::text AS status, revision FROM owner_assistant_links WHERE owner_id = ${ownerValue}::uuid AND assistant_id = ${actor.userId}::uuid FOR UPDATE`;
      if (!link || link.status !== "ACTIVE") return { status: "not-found" };
      linkRevision = link.revision;
    }
    if (!(await holdRpoWriteAuthority(tx))) return { status: "unavailable" };
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    const target = id?.success ? id.data : null,
      digest = createHash("sha256")
        .update(
          JSON.stringify({
            ownerId: ownerValue,
            actorId: actor.userId,
            linkRevision,
            operation,
            target,
            input,
          }),
        )
        .digest("hex");
    const [prior] = await tx.$queryRaw<
      Array<{
        modality_id: string;
        payload_digest: string;
        result_version: number;
      }>
    >`SELECT modality_id, payload_digest, result_version FROM custom_modality_receipts WHERE owner_id = ${ownerValue}::uuid AND actor_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid`;
    if (prior)
      return prior.payload_digest === digest
        ? {
            status: "replayed",
            id: prior.modality_id,
            version: prior.result_version,
          }
        : { status: "idempotency-conflict" };
    let resultId: string, version: number;
    if (operation === "CREATE") {
      const value = create.safeParse(body);
      if (!value.success) return { status: "invalid" };
      const [duplicate] = await tx.$queryRaw<
        Array<{ id: string }>
      >`SELECT id FROM custom_modalities WHERE owner_id = ${ownerValue}::uuid AND lower(name) = lower(${value.data.name})`;
      if (duplicate) return { status: "name-conflict" };
      resultId = randomUUID();
      version = 1;
      await tx.$executeRaw`INSERT INTO custom_modalities (id, owner_id, name, version) VALUES (${resultId}::uuid, ${ownerValue}::uuid, ${value.data.name}, ${version})`;
    } else {
      const [row] = await tx.$queryRaw<
        Array<{ name: string; version: number; retired_at: Date | null }>
      >`SELECT name, version, retired_at FROM custom_modalities WHERE id = ${target}::uuid AND owner_id = ${ownerValue}::uuid FOR UPDATE`;
      if (!row) return { status: "not-found" };
      if (!("baseVersion" in input) || row.version !== input.baseVersion)
        return { status: "version-conflict" };
      if (row.retired_at) return { status: "state-conflict" };
      resultId = target!;
      version = row.version + 1;
      if (operation === "EDIT") {
        const value = edit.safeParse(body);
        if (!value.success) return { status: "invalid" };
        if (row.name === value.data.name) return { status: "state-conflict" };
        const [duplicate] = await tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT id FROM custom_modalities WHERE owner_id = ${ownerValue}::uuid AND id <> ${resultId}::uuid AND lower(name) = lower(${value.data.name})`;
        if (duplicate) return { status: "name-conflict" };
        await tx.$executeRaw`UPDATE custom_modalities SET name = ${value.data.name}, version = ${version} WHERE id = ${resultId}::uuid AND owner_id = ${ownerValue}::uuid`;
      } else {
        // Retain ambiguous current-day and no-end cases until their boundary policy is settled.
        const checkedAt = clock(),
          earliestDate = new Date(checkedAt.getTime() - 14 * 60 * 60_000)
            .toISOString()
            .slice(0, 10);
        const [used] = await tx.$queryRaw<
          Array<{ present: boolean }>
        >`SELECT EXISTS (
      SELECT 1 FROM civil_appointments WHERE owner_id = ${ownerValue}::uuid AND custom_modality_id = ${resultId}::uuid AND deleted_at IS NULL AND cancelled_at IS NULL AND completed_at IS NULL
        AND ((temporal_type = 'DATE_ONLY' AND start_date >= ${earliestDate}::date) OR (temporal_type = 'ALL_DAY' AND end_date > ${earliestDate}::date))
    ) OR EXISTS (
      SELECT 1 FROM timed_appointments WHERE owner_id = ${ownerValue}::uuid AND custom_modality_id = ${resultId}::uuid AND deleted_at IS NULL AND cancelled_at IS NULL AND completed_at IS NULL
        AND (ends_at IS NULL OR ends_at > ${checkedAt})
    ) AS present`;
        if (!used || used.present) return { status: "unavailable" };
        // All revisions are considered until the effective-range and exception
        // contract is integrated. Series activation must hold the calendar lock.
        const series = await tx.$queryRaw<
          Array<{ template: unknown; rule: unknown }>
        >`
      SELECT template, rule FROM civil_recurrence_revisions
      WHERE owner_id = ${ownerValue}::uuid AND custom_modality_id = ${resultId}::uuid
      ORDER BY series_id, revision LIMIT 501 FOR SHARE
    `;
        if (
          series.length > 500 ||
          series.some((item) =>
            civilSeriesReferenceMightBeActive(
              item.template,
              item.rule,
              checkedAt,
            ),
          )
        )
          return { status: "unavailable" };
        const retirementTime = clock();
        if (retirementTime.getTime() < checkedAt.getTime())
          return { status: "unavailable" };
        await tx.$executeRaw`UPDATE custom_modalities SET retired_at = ${retirementTime}, version = ${version} WHERE id = ${resultId}::uuid AND owner_id = ${ownerValue}::uuid`;
      }
    }
    const finalActor = await authenticateAccessToken(tx, token, clock);
    if (!finalActor || finalActor.sessionId !== actor.sessionId)
      throw new Error("Session changed");
    const now = clock();
    await tx.$executeRaw`INSERT INTO custom_modality_receipts (owner_id, actor_id, request_key, modality_id, payload_digest, result_version) VALUES (${ownerValue}::uuid, ${actor.userId}::uuid, ${input.requestKey}::uuid, ${resultId}::uuid, ${digest}, ${version})`;
    await tx.$executeRaw`INSERT INTO custom_modality_revisions (modality_id, owner_id, version, actor_id, operation, occurred_at, snapshot) SELECT id, owner_id, version, ${actor.userId}::uuid, ${operation}, ${now}, to_jsonb(m) FROM custom_modalities m WHERE id = ${resultId}::uuid AND owner_id = ${ownerValue}::uuid`;
    return { status: "applied", id: resultId, version };
  });
}
