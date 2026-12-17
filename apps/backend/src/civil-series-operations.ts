import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient, Prisma } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { runAgendaMutation } from "./calendar-repository.js";
import { civilAppointmentInputSchema } from "./civil-appointment-service.js";
import {
  civilRecurrenceRuleSchema,
  dateForOrdinal,
} from "./civil-recurrence.js";
import { civilDate, currentCivilDay } from "./civil-temporal.js";
import { projectCivilSeriesWindow } from "./civil-series-projection.js";
import {
  scope,
  planMaterializedCivilSeriesChanges,
} from "./civil-series-change-plan.js";

const uuid = z.uuid().transform((v) => v.toLowerCase());
const shared = {
  requestKey: uuid,
  baseVersion: z.number().int().positive().max(2147483646),
  confirmed: z.literal(true),
  confirmationToken: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
};
const windowFields = {
  ...shared,
  untilExclusive: civilDate,
  limit: z.number().int().min(1).max(1000),
};
const text = z.string().trim().min(1).max(4096);
const command = z.discriminatedUnion("operation", [
  z.strictObject({ ...windowFields, operation: z.literal("ACTIVATE") }),
  z.strictObject({ ...windowFields, operation: z.literal("EXTEND") }),
  z.strictObject({
    ...shared,
    operation: z.literal("EDIT"),
    scope,
    changes: z
      .strictObject({
        title: text.optional(),
        reason: text.optional(),
        place: text.optional(),
      })
      .refine((o) => Object.keys(o).length > 0),
  }),
]);
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
type Root = {
  calendar_id: string;
  template: unknown;
  rule: unknown;
  version: number;
};
type Occurrence = {
  id: string;
  ordinal: number;
  version: number;
  startDate: string;
  completedAt: Date | null;
  cancelledAt: Date | null;
  deletedAt: Date | null;
};
type Page = {
  ordinal: number;
  startDate: string;
  endDate?: string;
  busy?: boolean;
};
type Template = z.output<typeof civilAppointmentInputSchema>;

async function loadSource(
  tx: Prisma.TransactionClient,
  owner: string,
  id: string,
  activate: boolean,
) {
  if (activate) {
    const [draft] = await tx.$queryRaw<
      Root[]
    >`SELECT calendar_id,template,rule,version FROM civil_series_drafts WHERE id=${id}::uuid AND owner_id=${owner}::uuid AND discarded_at IS NULL FOR UPDATE`;
    return draft;
  }
  const [source] = await tx.$queryRaw<
    Root[]
  >`SELECT s.calendar_id,r.template,r.rule,s.current_revision AS version
 FROM civil_recurrence_series s JOIN civil_recurrence_revisions r ON (r.series_id,r.owner_id,r.revision)=(s.id,s.owner_id,s.current_revision)
 WHERE s.id=${id}::uuid AND s.owner_id=${owner}::uuid FOR UPDATE OF s`;
  return source;
}

async function conflicts(
  tx: Prisma.TransactionClient,
  owner: string,
  page: Page[],
  zone: string,
) {
  // A date without time has no duration. This comparison only reports possible collisions.
  return tx.$queryRaw<
    { kind: string; id: string; version: number; ordinal: number }[]
  >`
 WITH proposed AS (SELECT ordinal,"startDate" AS start_date, COALESCE("endDate","startDate"+1) AS end_date
 FROM jsonb_to_recordset(${JSON.stringify(page)}::jsonb) AS p(ordinal int,"startDate" date,"endDate" date))
 SELECT 'civil' AS kind,a.id::text,a.version,p.ordinal FROM proposed p JOIN civil_appointments a
 ON a.owner_id=${owner}::uuid AND a.deleted_at IS NULL AND a.cancelled_at IS NULL
 AND a.start_date<p.end_date AND COALESCE(a.end_date,a.start_date+1)>p.start_date
 UNION ALL
 SELECT 'timed',a.id::text,a.version,p.ordinal FROM proposed p JOIN timed_appointments a
 ON a.owner_id=${owner}::uuid AND a.deleted_at IS NULL AND a.cancelled_at IS NULL
 AND a.starts_at < (p.end_date::timestamp AT TIME ZONE ${zone})
 AND (a.ends_at > (p.start_date::timestamp AT TIME ZONE ${zone}) OR (a.ends_at IS NULL AND a.starts_at >= (p.start_date::timestamp AT TIME ZONE ${zone})))
 UNION ALL
 SELECT 'within',other.ordinal::text,1,p.ordinal FROM proposed p JOIN proposed other ON other.ordinal<p.ordinal AND other.end_date>p.start_date
 ORDER BY 1,2,4 LIMIT 1001`;
}

async function materialize(
  tx: Prisma.TransactionClient,
  owner: string,
  id: string,
  revision: number,
  t: Template,
  customName: string | null,
  page: Page[],
  now: Date,
) {
  const records = page.map((item) => ({ ...item, id: randomUUID() }));
  const json = JSON.stringify(records);
  await tx.$executeRaw`INSERT INTO civil_appointments(id,owner_id,calendar_id,temporal_type,title,reason,place,address,modality,custom_modality_id,custom_modality_name,meeting_link,phone_number,priority,visibility,start_date,end_date,busy,created_at)
 SELECT p.id,${owner}::uuid,${t.calendarId}::uuid,${t.type},${t.title},${t.reason},${t.place},${t.address ?? null},${t.modality},${t.customModalityId ?? null}::uuid,${customName},${t.meetingLink ?? null},${t.phoneNumber ?? null},${t.priority},${t.visibility},p."startDate",p."endDate",p.busy,${now}
 FROM jsonb_to_recordset(${json}::jsonb) AS p(id uuid,"startDate" date,"endDate" date,busy boolean)`;
  await tx.$executeRaw`INSERT INTO civil_recurrence_occurrences(series_id,owner_id,ordinal,appointment_id,source_revision,nominal_date)
 SELECT ${id}::uuid,${owner}::uuid,p.ordinal,p.id,${revision},p."startDate"
 FROM jsonb_to_recordset(${json}::jsonb) AS p(id uuid,ordinal int,"startDate" date)`;
  const ids = records.map((r) => r.id);
  await tx.$executeRaw`INSERT INTO civil_appointment_categories (appointment_id,owner_id,category_id)
 SELECT a.id,a.owner_id,c.category_id FROM civil_appointments a JOIN civil_recurrence_revision_categories c ON c.owner_id=a.owner_id
 WHERE a.id=ANY(${ids}::uuid[]) AND a.owner_id=${owner}::uuid AND c.series_id=${id}::uuid AND c.revision=${revision}`;
  return ids;
}

async function recordHistory(
  tx: Prisma.TransactionClient,
  owner: string,
  ids: string[],
  now: Date,
  op: "CREATE" | "EDIT",
) {
  await tx.$executeRaw`INSERT INTO civil_appointment_category_sets(appointment_id,owner_id,revision)
 SELECT id,owner_id,version FROM civil_appointments WHERE owner_id=${owner}::uuid AND id=ANY(${ids}::uuid[])`;
  await tx.$executeRaw`INSERT INTO civil_appointment_category_revisions(appointment_id,owner_id,revision,category_id)
 SELECT a.id,a.owner_id,a.version,c.category_id FROM civil_appointments a JOIN civil_appointment_categories c ON (c.appointment_id,c.owner_id)=(a.id,a.owner_id)
 WHERE a.owner_id=${owner}::uuid AND a.id=ANY(${ids}::uuid[])`;
  await tx.$executeRaw`INSERT INTO civil_appointment_revisions(appointment_id,owner_id,version,actor_id,operation,occurred_at,snapshot)
 SELECT id,owner_id,version,owner_id,${op},${now},to_jsonb(a) FROM civil_appointments a
 WHERE owner_id=${owner}::uuid AND id=ANY(${ids}::uuid[])`;
}

/** Local owner contract. A preview is never sufficient on its own: recompute
 * the same affected set and collisions while holding the owner's calendar. */
export async function operateCivilSeries(
  db: PrismaClient,
  token: unknown,
  target: unknown,
  body: unknown,
  clock: () => Date,
) {
  const key = uuid.safeParse(target),
    parsed = command.safeParse(body);
  if (!key.success || !parsed.success) return { status: "invalid" as const };
  const id = key.data,
    input = parsed.data,
    activate = input.operation === "ACTIVATE",
    revision = activate ? 1 : input.baseVersion + 1;
  const digest = hash(["series-v1", id, input]);
  return runAgendaMutation(db, async (tx, admit) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" as const };
    const owner = actor.userId;
    const [calendar] = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM calendars WHERE owner_id=${owner}::uuid FOR UPDATE`;
    if (!calendar) return { status: "not-found" as const };
    await admit();
    const [receipt] = await tx.$queryRaw<
      { payload_digest: string }[]
    >`SELECT payload_digest FROM civil_appointment_mutation_receipts WHERE owner_id=${owner}::uuid AND request_key=${input.requestKey}::uuid`;
    if (receipt) {
      const current = await authenticateAccessToken(tx, token, clock);
      if (!current || current.sessionId !== actor.sessionId)
        return { status: "unauthorized" as const };
      return receipt.payload_digest === digest
        ? { status: "replayed" as const, revision }
        : { status: "idempotency-conflict" as const };
    }
    const root = await loadSource(tx, owner, id, activate);
    if (!root || root.calendar_id !== calendar.id)
      return { status: "not-found" as const };
    if (root.version !== input.baseVersion)
      return { status: "version-conflict" as const };
    if (
      activate &&
      (await tx.civilRecurrenceSeries.findFirst({
        where: { id, ownerId: owner },
      }))
    )
      return { status: "state-conflict" as const };
    const template = civilAppointmentInputSchema.safeParse(root.template),
      rule = civilRecurrenceRuleSchema.safeParse(root.rule);
    if (!template.success || !rule.success || !rule.data.timeZone)
      return { status: "invalid" as const };
    const t = template.data,
      zone = rule.data.timeZone;
    if (
      t.calendarId.toLowerCase() !== calendar.id ||
      t.startDate !== rule.data.startDate ||
      (t.modality === "CUSTOM") !== !!t.customModalityId ||
      (!!t.meetingLink && t.modality !== "VIRTUAL") ||
      (!!t.phoneNumber && t.modality !== "PHONE") ||
      (t.modality === "IN_PERSON" && !t.address)
    )
      return { status: "invalid" as const };
    let customName: string | null = null;
    if (t.customModalityId) {
      const [custom] = await tx.$queryRaw<
        { name: string }[]
      >`SELECT name FROM custom_modalities WHERE owner_id=${owner}::uuid AND id=${t.customModalityId}::uuid AND retired_at IS NULL FOR UPDATE`;
      if (!custom) return { status: "not-found" as const };
      customName = custom.name;
    }
    const categories = t.categoryIds ?? [];
    if (categories.length) {
      const active = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM categories WHERE owner_id=${owner}::uuid AND id=ANY(${categories}::uuid[]) AND retired_at IS NULL ORDER BY id FOR UPDATE`;
      if (active.length !== categories.length)
        return { status: "not-found" as const };
    }
    let page: Page[] = [],
      changed: string[] = [],
      preserved = 0,
      first = 0,
      nextTemplate = t;
    let preview: unknown;
    let collisions: Awaited<ReturnType<typeof conflicts>> = [];
    const today = currentCivilDay(clock(), zone);
    if (!today) return { status: "unavailable" as const };
    if (input.operation === "EDIT") {
      const start = input.scope.kind === "ALL" ? 0 : input.scope.ordinal;
      const rows = await tx.$queryRaw<
        Occurrence[]
      >`SELECT a.id,o.ordinal,a.version,to_char(a.start_date,'YYYY-MM-DD') AS "startDate",a.completed_at AS "completedAt",a.cancelled_at AS "cancelledAt",a.deleted_at AS "deletedAt"
 FROM civil_recurrence_occurrences o JOIN civil_appointments a ON (a.id,a.owner_id)=(o.appointment_id,o.owner_id)
 WHERE o.series_id=${id}::uuid AND o.owner_id=${owner}::uuid AND o.ordinal>=${start}
 AND (${input.scope.kind !== "ONE"} OR o.ordinal=${start}) ORDER BY o.ordinal LIMIT 1001 FOR UPDATE OF o,a`;
      if (rows.length > 1000) return { status: "unavailable" as const };
      const plan = planMaterializedCivilSeriesChanges(
        { scope: input.scope, occurrences: rows },
        clock(),
        zone,
      );
      if (plan.status !== "ready" || !plan.affected.length)
        return { status: "state-conflict" as const };
      first = plan.affected[0].ordinal;
      changed = plan.affected.map((x) => x.id);
      preserved = plan.preserved.length;
      preview = plan;
      if (input.scope.kind !== "ONE") nextTemplate = { ...t, ...input.changes };
    } else {
      const [cursor] = await tx.$queryRaw<
        { next: number }[]
      >`SELECT COALESCE(max(ordinal)+1,0)::int AS next FROM civil_recurrence_occurrences WHERE series_id=${id}::uuid AND owner_id=${owner}::uuid`;
      first = cursor.next;
      const start = dateForOrdinal(rule.data, first);
      if (!start || start <= today || start >= input.untilExclusive)
        return { status: "state-conflict" as const };
      const result = projectCivilSeriesWindow(t, rule.data, {
        start,
        end: input.untilExclusive,
        nextOrdinal: first,
        maxOccurrences: input.limit,
        maxScanned: input.limit,
      });
      if (result.status !== "ok" || !result.occurrences.length)
        return { status: "state-conflict" as const };
      page = result.occurrences;
      collisions = await conflicts(tx, owner, page, zone);
      if (collisions.length > 1000) return { status: "unavailable" as const };
      preview = page;
    }
    const current = await authenticateAccessToken(tx, token, clock),
      now = clock();
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    if (currentCivilDay(now, zone) !== today)
      return { status: "unavailable" as const };
    const confirmationToken = hash([
      "confirm-series-v1",
      owner,
      id,
      { ...input, confirmationToken: undefined },
      t,
      customName,
      rule.data,
      preview,
      collisions,
    ]);
    if (input.confirmationToken !== confirmationToken)
      return {
        status: "overlap" as const,
        confirmationToken,
        affected: changed.length + page.length,
        preserved,
        collisions: collisions.length,
        first,
      };
    if (activate) {
      await tx.$executeRaw`INSERT INTO civil_recurrence_series(id,owner_id,calendar_id,current_revision,created_by,created_at)
 VALUES (${id}::uuid,${owner}::uuid,${calendar.id}::uuid,1,${owner}::uuid,${now})`;
    }
    await tx.$executeRaw`INSERT INTO civil_recurrence_revisions(series_id,owner_id,revision,effective_from_ordinal,template,rule,custom_modality_id,actor_id,created_at)
 VALUES(${id}::uuid,${owner}::uuid,${revision},${first},${JSON.stringify(nextTemplate)}::jsonb,${JSON.stringify(rule.data)}::jsonb,${t.customModalityId ?? null}::uuid,${owner}::uuid,${now})`;
    if (categories.length)
      await tx.$executeRaw`INSERT INTO civil_recurrence_revision_categories(series_id,owner_id,revision,category_id)
 SELECT ${id}::uuid,${owner}::uuid,${revision},unnest(${categories}::uuid[])`;
    if (!activate)
      await tx.$executeRaw`UPDATE civil_recurrence_series SET current_revision=${revision} WHERE id=${id}::uuid AND owner_id=${owner}::uuid`;
    if (input.operation === "EDIT") {
      const patch = input.changes;
      const count =
        await tx.$executeRaw`UPDATE civil_appointments SET title=COALESCE(${patch.title ?? null},title),reason=COALESCE(${patch.reason ?? null},reason),place=COALESCE(${patch.place ?? null},place),version=version+1
 WHERE owner_id=${owner}::uuid AND id=ANY(${changed}::uuid[]) AND completed_at IS NULL AND cancelled_at IS NULL AND deleted_at IS NULL AND start_date>${today}::date`;
      if (count !== changed.length) throw new Error("Incomplete series update");
      await tx.$executeRaw`UPDATE civil_recurrence_occurrences SET source_revision=${revision} WHERE owner_id=${owner}::uuid AND series_id=${id}::uuid AND appointment_id=ANY(${changed}::uuid[])`;
    } else
      changed = await materialize(
        tx,
        owner,
        id,
        revision,
        t,
        customName,
        page,
        now,
      );
    await recordHistory(
      tx,
      owner,
      changed,
      now,
      input.operation === "EDIT" ? "EDIT" : "CREATE",
    );
    await tx.$executeRaw`INSERT INTO civil_appointment_mutation_receipts(owner_id,request_key,appointment_id,payload_digest,result_version)
 SELECT owner_id,${input.requestKey}::uuid,id,${digest},version FROM civil_appointments WHERE owner_id=${owner}::uuid AND id=${changed[0]}::uuid`;
    const final = await authenticateAccessToken(tx, token, clock);
    if (
      !final ||
      final.sessionId !== actor.sessionId ||
      currentCivilDay(clock(), zone) !== today
    )
      throw new Error("Series admission expired");
    return { status: "applied" as const, revision };
  });
}
