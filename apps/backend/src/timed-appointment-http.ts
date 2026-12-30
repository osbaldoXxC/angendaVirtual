import { sendCalendarPage } from "./agenda-cache.js";
import type { PrismaClient } from "@prisma/client";
import { createHash } from "node:crypto";
import {
  Router,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import { z } from "zod";
import {
  ACCESS_COOKIE_NAME,
  getAuthWebOrigin,
  handleAuthPreflight,
  protectAuthRequest,
  readAuthJson,
  sendAuthJson,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import { authenticateAccessToken } from "./session-tokens.js";
import { createOwnedCivilAppointment } from "./civil-appointment-service.js";
import { civilAppointmentInRange, civilRange } from "./civil-temporal.js";
import {
  civilRecurrenceRuleSchema,
  civilRecurrenceWindowSchema,
  expandCivilRecurrence,
} from "./civil-recurrence.js";
import { correctCompletedAppointment } from "./historical-correction.js";
import { correctPastCivil } from "./civil-historical-correction.js";
import { createDelegatedAppointment } from "./delegated-appointment-create.js";
import { createDelegatedCivilAppointment } from "./delegated-civil-create.js";
import { editOwnedCivilAppointment } from "./civil-appointment-edit.js";
import { changeCivilDeletion } from "./civil-appointment-deletion.js";
import { changeCivilVisibility } from "./civil-appointment-privacy.js";
import { cancelCivil } from "./civil-cancellation.js";
import { changeCivilDates } from "./civil-appointment-dates.js";
import { completeCivil } from "./civil-completion.js";
import {
  createOwnedTimedAppointment,
  type VerifyRecoverableRpo,
} from "./timed-appointment-service.js";
import { mutateOwnedTimedAppointment } from "./timed-appointment-mutation.js";
import { completeUnassignedAppointment } from "./appointment-completion.js";
import {
  changeAppointmentDeletion,
  previewAppointmentDeletion,
} from "./appointment-soft-delete.js";
import { listRecoverableAppointments } from "./recoverable-appointments.js";
import { assignAppointment } from "./appointment-assignments.js";
import { listAppointmentAssignments } from "./assignment-acknowledgments.js";
import {
  previewPrivatization,
  privatizeAppointment,
  shareAppointment,
} from "./appointment-privacy.js";
import { removeAppointmentAssignment } from "./appointment-assignment-removal.js";

const tokenPattern = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
const uuid = z.uuid();

export function readAppointmentAccessToken(
  request: Request,
  channel: AuthHttpChannel,
): string | null {
  const headers = request.headersDistinct.authorization;
  if (channel.kind === "mobile") {
    if (headers?.length !== 1) return null;
    return (
      /^Bearer ([A-Za-z0-9_-]{42}[AEIMQUYcgkosw048])$/i.exec(headers[0])?.[1] ??
      null
    );
  }
  if (headers !== undefined) return null;
  let result: string | null = null;
  for (const pair of request.headers.cookie?.split(";") ?? []) {
    const separator = pair.indexOf("=");
    if (
      (separator < 0 ? pair : pair.slice(0, separator)).trim() !==
      ACCESS_COOKIE_NAME
    )
      continue;
    if (result !== null || separator < 0) return null;
    result = pair.slice(separator + 1);
  }
  return result && tokenPattern.test(result) ? result : null;
}

export function createOwnedRepresentation(
  representation: string,
  actor: Readonly<{ userId: string; sessionId: string }>,
  body: object,
) {
  const serialized = JSON.stringify(body);
  const digest = createHash("sha256")
    .update(
      JSON.stringify([
        representation,
        actor.userId,
        actor.sessionId,
        serialized,
      ]),
    )
    .digest("hex");
  return { serialized, etag: '"' + digest + '"' };
}

/** Call only after the current session and the owner snapshot are verified. */
export function sendOwnedRepresentation(
  request: Request,
  response: Response,
  origin: string | null,
  { serialized, etag }: ReturnType<typeof createOwnedRepresentation>,
) {
  response.set("ETag", etag);
  if (origin !== null) response.set("Access-Control-Expose-Headers", "ETag");
  const matched = request
    .get("If-None-Match")
    ?.split(",")
    .some((value) => {
      const tag = value.trim();
      return tag === etag || tag === "W/" + etag;
    });
  if (matched) {
    response.status(304).end();
    return;
  }
  response.status(200).type("application/json").end(serialized);
}

function handle(action: RequestHandler): RequestHandler {
  return async (request, response, next) => {
    try {
      await action(request, response, next);
    } catch {
      response.status(503).end();
    }
  };
}

export type TimedAppointmentHttpDependencies = {
  prisma: PrismaClient;
  clock: () => Date;
  channel: AuthHttpChannel;
  /** Only a trusted server-side verifier may be supplied; absent means writes are disabled. */
  verifyRecoverableRpo?: VerifyRecoverableRpo;
};

/** Mount at a dedicated appointment prefix before any body parser. */
export function createTimedAppointmentRouter(
  dependencies: TimedAppointmentHttpDependencies,
) {
  const { prisma, clock, channel, verifyRecoverableRpo } = dependencies;
  const origin = getAuthWebOrigin(channel);
  const router = Router({ caseSensitive: true, strict: true });
  const post = protectAuthRequest(origin, "POST");
  const get = protectAuthRequest(origin, "GET");

  router
    .route("/delegated-civil/:ownerId")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const { ownerId } = request.params;
        if (typeof ownerId !== "string") {
          response.status(400).end();
          return;
        }
        const result = await createDelegatedCivilAppointment(
          prisma,
          token,
          ownerId,
          request.body,
          clock,
        );
        switch (result.status) {
          case "created":
          case "replayed":
            sendAuthJson(response, result.status === "created" ? 201 : 200, {
              id: result.appointmentId,
            });
            return;
          case "invalid":
            response.status(400).end();
            return;
          case "unauthorized":
            response.status(401).end();
            return;
          case "not-found":
            response.status(404).end();
            return;
          case "idempotency-conflict":
            response.status(409).end();
            return;
          case "unavailable":
            response.status(503).end();
            return;
        }
      }),
    );

  router
    .route("/delegated/:ownerId")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const { ownerId } = request.params;
        if (typeof ownerId !== "string") {
          response.status(400).end();
          return;
        }
        const result = await createDelegatedAppointment(
          prisma,
          token,
          ownerId,
          request.body,
          clock,
        );
        switch (result.status) {
          case "created":
          case "replayed":
            sendAuthJson(response, result.status === "created" ? 201 : 200, {
              id: result.appointmentId,
            });
            return;
          case "overlap":
            sendAuthJson(response, 409, {
              code: "OVERLAP_CONFIRMATION_REQUIRED",
              confirmationToken: result.confirmationToken,
            });
            return;
          case "invalid":
            response.status(400).end();
            return;
          case "unauthorized":
            response.status(401).end();
            return;
          case "calendar-not-found":
          case "category-not-found":
            response.status(404).end();
            return;
          case "idempotency-conflict":
            response.status(409).end();
            return;
          case "unavailable":
            response.status(503).end();
            return;
        }
      }),
    );

  // Preview only: no series or appointment is created, modified, or authorized.
  router
    .route("/civil/recurrence-preview")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(async (request, response) => {
        const input = z
          .strictObject({
            rule: civilRecurrenceRuleSchema,
            window: civilRecurrenceWindowSchema,
          })
          .safeParse(request.body);
        if (!input.success) {
          response.status(400).end();
          return;
        }
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const result = await prisma.$transaction(async (tx) => {
          const actor = await authenticateAccessToken(tx, token, clock);
          if (!actor) return null;
          const preview = expandCivilRecurrence(
            input.data.rule,
            input.data.window,
          );
          const current = await authenticateAccessToken(tx, token, clock);
          return current && current.sessionId === actor.sessionId
            ? preview
            : null;
        });
        if (!result) {
          response.status(401).end();
          return;
        }
        sendAuthJson(response, 200, result);
      }),
    );

  router
    .route("/")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const result = await createOwnedTimedAppointment(
          prisma,
          token,
          request.body,
          clock,
          verifyRecoverableRpo,
        );
        switch (result.status) {
          case "created":
          case "replayed":
            sendAuthJson(response, result.status === "created" ? 201 : 200, {
              id: result.appointmentId,
            });
            return;
          case "invalid":
            response.status(400).end();
            return;
          case "unauthorized":
            response.status(401).end();
            return;
          case "calendar-not-found":
            response.status(404).end();
            return;
          case "category-not-found":
            response.status(404).end();
            return;
          case "overlap":
            sendAuthJson(response, 409, {
              code: "OVERLAP_CONFIRMATION_REQUIRED",
              confirmationToken: result.confirmationToken,
            });
            return;
          case "idempotency-conflict":
            sendAuthJson(response, 409, { code: "IDEMPOTENCY_CONFLICT" });
            return;
          case "unavailable":
            response.status(503).end();
            return;
        }
      }),
    );

  router
    .route("/civil")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const result = await createOwnedCivilAppointment(
          prisma,
          token,
          request.body,
          clock,
        );
        switch (result.status) {
          case "created":
          case "replayed":
            sendAuthJson(response, result.status === "created" ? 201 : 200, {
              id: result.appointmentId,
            });
            return;
          case "invalid":
            response.status(400).end();
            return;
          case "unauthorized":
            response.status(401).end();
            return;
          case "calendar-not-found":
          case "category-not-found":
            response.status(404).end();
            return;
          case "idempotency-conflict":
            sendAuthJson(response, 409, { code: "IDEMPOTENCY_CONFLICT" });
            return;
          case "unavailable":
            response.status(503).end();
            return;
        }
      }),
    );

  const listCivil: RequestHandler = handle(async (request, response) => {
    const range = civilRange.safeParse({
      start: request.params.start,
      end: request.params.end,
    });
    const cursor = request.params.cursor
      ? uuid.safeParse(request.params.cursor)
      : null;
    if (!range.success || (cursor && !cursor.success)) {
      response.status(400).end();
      return;
    }
    const token = readAppointmentAccessToken(request, channel);
    if (!token) {
      response.status(401).end();
      return;
    }
    const inRange = civilAppointmentInRange(range.data.start, range.data.end);
    const result = await prisma.$transaction(async (tx) => {
      const actor = await authenticateAccessToken(tx, token, clock);
      if (!actor) return { status: "unauthorized" as const };
      let cursorDate: string | null = null;
      if (cursor?.success) {
        const [anchor] = await tx.$queryRaw<Array<{ start_date: string }>>`
          SELECT to_char(start_date, 'YYYY-MM-DD') AS start_date FROM civil_appointments
          WHERE id = ${cursor.data}::uuid AND owner_id = ${actor.userId}::uuid AND deleted_at IS NULL
            AND ${inRange}
        `;
        if (!anchor) return { status: "invalid" as const };
        cursorDate = anchor.start_date;
      }
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          calendar_id: string;
          temporal_type: string;
          title: string;
          reason: string;
          place: string;
          address: string | null;
          modality: string;
          custom_modality_id: string | null;
          custom_modality_name: string | null;
          meeting_link: string | null;
          phone_number: string | null;
          priority: string;
          visibility: string;
          viewer_links: Record<string, number> | null;
          start_date: string;
          end_date: string | null;
          busy: boolean | null;
          version: number;
          cancelled_at: Date | null;
          completed_at: Date | null;
          category_names: string[];
          recurrence: {
            seriesId: string;
            ordinal: number;
            nominalDate: string;
            sourceRevision: number;
          } | null;
        }>
      >`
        SELECT id, calendar_id, temporal_type, title, reason, place, address, modality, custom_modality_id, custom_modality_name, meeting_link, phone_number, priority, visibility, viewer_links,
          to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(end_date, 'YYYY-MM-DD') AS end_date, busy, version, cancelled_at, completed_at,
          ARRAY(SELECT c.name FROM civil_appointment_categories ac JOIN categories c ON c.id = ac.category_id AND c.owner_id = ac.owner_id
            WHERE ac.appointment_id = a.id AND ac.owner_id = a.owner_id ORDER BY c.name, c.id) AS category_names,
          (SELECT json_build_object('seriesId', o.series_id, 'ordinal', o.ordinal, 'nominalDate', to_char(o.nominal_date, 'YYYY-MM-DD'), 'sourceRevision', o.source_revision)
            FROM civil_recurrence_occurrences o WHERE o.appointment_id = a.id AND o.owner_id = a.owner_id) AS recurrence
        FROM civil_appointments a WHERE owner_id = ${actor.userId}::uuid AND deleted_at IS NULL
          AND ${inRange}
          AND (${cursorDate}::date IS NULL OR (start_date, id) > (${cursorDate}::date, ${cursor?.success ? cursor.data : null}::uuid))
        ORDER BY start_date, id LIMIT 101
      `;
      const current = await authenticateAccessToken(tx, token, clock);
      if (!current || current.sessionId !== actor.sessionId)
        return { status: "unauthorized" as const };
      const page = rows.slice(0, 100);
      return {
        status: "ok" as const,
        actor,
        items: page.map((row) => ({
          id: row.id,
          calendarId: row.calendar_id,
          type: row.temporal_type,
          title: row.title,
          reason: row.reason,
          place: row.place,
          address: row.address,
          modality: row.modality,
          customModalityId: row.custom_modality_id,
          customModalityName: row.custom_modality_name,
          meetingLink: row.meeting_link,
          phoneNumber: row.phone_number,
          priority: row.priority,
          visibility: row.visibility,
          ...(row.viewer_links ? { viewerLinks: row.viewer_links } : {}),
          startDate: row.start_date,
          cancelledAt: row.cancelled_at,
          completedAt: row.completed_at,
          categoryNames: row.category_names,
          recurrence: row.recurrence,
          ...(row.temporal_type === "ALL_DAY"
            ? { endDate: row.end_date, busy: row.busy }
            : {}),
          version: row.version,
        })),
        nextCursor: rows.length > 100 ? page[page.length - 1].id : null,
      };
    });
    if (result.status === "unauthorized") {
      response.status(401).end();
      return;
    }
    if (result.status === "invalid") {
      response.status(400).end();
      return;
    }
    sendCalendarPage(request, response, result.actor, {
      items: result.items,
      nextCursor: result.nextCursor,
    });
  });
  for (const path of [
    "/civil/range/:start/:end",
    "/civil/range/:start/:end/:cursor",
  ]) {
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(get, listCivil);
  }

  const listDeletedCivil: RequestHandler = handle(async (request, response) => {
    const cursor =
      request.params.cursor === undefined
        ? null
        : uuid.safeParse(request.params.cursor);
    if (cursor && !cursor.success) {
      response.status(400).end();
      return;
    }
    const token = readAppointmentAccessToken(request, channel);
    if (!token) {
      response.status(401).end();
      return;
    }
    const result = await prisma.$transaction(async (tx) => {
      const actor = await authenticateAccessToken(tx, token, clock);
      if (!actor) return { status: "unauthorized" as const };
      const now = clock(),
        cutoff = new Date(now.getTime() - 90 * 24 * 60 * 60_000);
      if (cursor?.success) {
        const [anchor] = await tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT id FROM civil_appointments WHERE id = ${cursor.data}::uuid AND owner_id = ${actor.userId}::uuid AND deleted_at IS NOT NULL`;
        if (!anchor) return { status: "invalid" as const };
      }
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          title: string;
          start_date: string;
          deleted_at: Date;
          version: number;
        }>
      >`
        SELECT id, title, to_char(start_date, 'YYYY-MM-DD') AS start_date, deleted_at, version FROM civil_appointments
        WHERE owner_id = ${actor.userId}::uuid AND visibility = 'PRIVATE' AND deleted_at > ${cutoff} AND deleted_at <= ${now}
          AND id > ${cursor?.success ? cursor.data : "00000000-0000-0000-0000-000000000000"}::uuid ORDER BY id LIMIT 51 FOR SHARE
      `;
      const current = await authenticateAccessToken(tx, token, clock),
        checkedAt = clock();
      if (!current || current.sessionId !== actor.sessionId)
        return { status: "unauthorized" as const };
      const page = rows.slice(0, 50);
      const items = page
        .filter(
          (row) =>
            row.deleted_at <= checkedAt &&
            checkedAt.getTime() - row.deleted_at.getTime() <
              90 * 24 * 60 * 60_000,
        )
        .map((row) => ({
          id: row.id,
          title: row.title,
          startDate: row.start_date,
          deletedAt: row.deleted_at,
          restorableUntil: new Date(
            row.deleted_at.getTime() + 90 * 24 * 60 * 60_000,
          ),
          version: row.version,
        }));
      return {
        status: "ok" as const,
        items,
        nextCursor: rows.length > 50 ? page[page.length - 1].id : null,
      };
    });
    if (result.status === "unauthorized") {
      response.status(401).end();
      return;
    }
    if (result.status === "invalid") {
      response.status(400).end();
      return;
    }
    sendAuthJson(response, 200, {
      items: result.items,
      nextCursor: result.nextCursor,
    });
  });
  for (const path of ["/civil/deleted", "/civil/deleted/page/:cursor"])
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(get, listDeletedCivil);
  for (const operation of ["DELETE", "RESTORE"] as const) {
    const path =
      operation === "DELETE" ? "/civil/:id/delete" : "/civil/:id/restore";
    router
      .route(path)
      .options(handleAuthPreflight(origin, "POST"))
      .post(
        post,
        readAuthJson,
        handle(async (request, response) => {
          const token = readAppointmentAccessToken(request, channel);
          if (!token) {
            response.status(401).end();
            return;
          }
          const { id } = request.params;
          if (typeof id !== "string") {
            response.status(400).end();
            return;
          }
          const result = await changeCivilDeletion(
            prisma,
            token,
            id,
            operation,
            request.body,
            clock,
          );
          switch (result.status) {
            case "overlap":
              sendAuthJson(response, 409, {
                code: "OVERLAP_CONFIRMATION_REQUIRED",
                confirmationToken: result.confirmationToken,
              });
              return;
            case "applied":
            case "replayed":
              sendAuthJson(response, 200, { version: result.version });
              return;
            case "invalid":
              response.status(400).end();
              return;
            case "unauthorized":
              response.status(401).end();
              return;
            case "not-found":
              response.status(404).end();
              return;
            case "version-conflict":
              response.status(412).end();
              return;
            case "state-conflict":
            case "idempotency-conflict":
              response.status(409).end();
              return;
            case "unavailable":
              response.status(503).end();
              return;
          }
        }),
      );
  }

  for (const visibility of ["PRIVATE", "SHARED"] as const) {
    const path =
      visibility === "PRIVATE" ? "/civil/:id/privatize" : "/civil/:id/share";
    router
      .route(path)
      .options(handleAuthPreflight(origin, "POST"))
      .post(
        post,
        readAuthJson,
        handle(async (request, response) => {
          const token = readAppointmentAccessToken(request, channel);
          if (!token) {
            response.status(401).end();
            return;
          }
          const { id } = request.params;
          if (typeof id !== "string") {
            response.status(400).end();
            return;
          }
          const result = await changeCivilVisibility(
            prisma,
            token,
            id,
            visibility,
            request.body,
            clock,
          );
          switch (result.status) {
            case "applied":
            case "replayed":
              sendAuthJson(response, 200, { version: result.version });
              return;
            case "invalid":
              response.status(400).end();
              return;
            case "unauthorized":
              response.status(401).end();
              return;
            case "not-found":
              response.status(404).end();
              return;
            case "version-conflict":
              response.status(412).end();
              return;
            case "state-conflict":
            case "idempotency-conflict":
              response.status(409).end();
              return;
            case "unavailable":
              response.status(503).end();
              return;
          }
        }),
      );
  }

  router
    .route("/civil/:id/historical-corrections")
    .options((request, response, next) =>
      handleAuthPreflight(
        origin,
        request.get("Access-Control-Request-Method") === "GET" ? "GET" : "POST",
      )(request, response, next),
    )
    .get(
      get,
      handle(async (request, response) => {
        const id = uuid.safeParse(request.params.id);
        if (!id.success) {
          response.status(400).end();
          return;
        }
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const result = await prisma.$transaction(async (tx) => {
          const actor = await authenticateAccessToken(tx, token, clock);
          if (!actor) return { status: "unauthorized" as const };
          const [appointment] = await tx.$queryRaw<
            Array<{
              historical_revision: number;
              version: number;
              title: string;
              reason: string;
              place: string;
              address: string | null;
              modality: string;
              meeting_link: string | null;
              phone_number: string | null;
            }>
          >`
          SELECT historical_revision, version, title, reason, place, address, modality, meeting_link, phone_number FROM civil_appointments WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid AND deleted_at IS NULL FOR SHARE
        `;
          if (!appointment) return { status: "not-found" as const };
          const current = await authenticateAccessToken(tx, token, clock);
          if (!current || current.sessionId !== actor.sessionId)
            return { status: "unauthorized" as const };
          return {
            status: "ok" as const,
            historicalRevision: appointment.historical_revision,
            version: appointment.version,
            title: appointment.title,
            reason: appointment.reason,
            place: appointment.place,
            address: appointment.address,
            modality: appointment.modality,
            meetingLink: appointment.meeting_link,
            phoneNumber: appointment.phone_number,
          };
        });
        if (result.status === "unauthorized") {
          response.status(401).end();
          return;
        }
        if (result.status === "not-found") {
          response.status(404).end();
          return;
        }
        sendAuthJson(response, 200, {
          historicalRevision: result.historicalRevision,
          version: result.version,
          title: result.title,
          reason: result.reason,
          place: result.place,
          address: result.address,
          modality: result.modality,
          meetingLink: result.meetingLink,
          phoneNumber: result.phoneNumber,
        });
      }),
    )
    .post(
      post,
      readAuthJson,
      handle(async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const { id } = request.params;
        if (typeof id !== "string") {
          response.status(400).end();
          return;
        }
        const result = await correctPastCivil(
          prisma,
          token,
          id,
          request.body,
          clock,
        );
        switch (result.status) {
          case "applied":
          case "replayed":
            sendAuthJson(response, 200, {
              historicalRevision: result.historicalRevision,
            });
            return;
          case "invalid":
            response.status(400).end();
            return;
          case "unauthorized":
            response.status(401).end();
            return;
          case "not-found":
            response.status(404).end();
            return;
          case "version-conflict":
            response.status(412).end();
            return;
          case "state-conflict":
          case "idempotency-conflict":
            response.status(409).end();
            return;
          case "unavailable":
            response.status(503).end();
            return;
        }
      }),
    );

  const listCivilHistoricalCorrections: RequestHandler = handle(
    async (request, response) => {
      const id = uuid.safeParse(request.params.id);
      const cursor =
        request.params.cursor === undefined
          ? null
          : z
              .string()
              .regex(/^[1-9][0-9]{0,9}$/)
              .transform(Number)
              .refine((value) => value <= 2147483647)
              .safeParse(request.params.cursor);
      if (!id.success || (cursor && !cursor.success)) {
        response.status(400).end();
        return;
      }
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      const result = await prisma.$transaction(async (tx) => {
        const actor = await authenticateAccessToken(tx, token, clock);
        if (!actor) return { status: "unauthorized" as const };
        const [appointment] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM civil_appointments WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid FOR SHARE
      `;
        if (!appointment) return { status: "not-found" as const };
        const before = cursor?.success ? cursor.data : 2147483648;
        if (cursor?.success) {
          const [anchor] = await tx.$queryRaw<Array<{ revision: number }>>`
          SELECT revision FROM civil_appointment_historical_corrections
          WHERE appointment_id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid AND revision = ${before}
        `;
          if (!anchor) return { status: "invalid" as const };
        }
        const rows = await tx.$queryRaw<
          Array<{
            revision: number;
            actor_id: string;
            occurred_at: Date;
            previous_content: unknown;
            corrected_content: unknown;
            justification: string;
          }>
        >`
        SELECT revision, actor_id, occurred_at, previous_content, corrected_content, justification
        FROM civil_appointment_historical_corrections
        WHERE appointment_id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid AND revision < ${before}::bigint
        ORDER BY revision DESC LIMIT 51
      `;
        const current = await authenticateAccessToken(tx, token, clock);
        if (!current || current.sessionId !== actor.sessionId)
          return { status: "unauthorized" as const };
        const page = rows.slice(0, 50);
        return {
          status: "ok" as const,
          items: page.map((row) => ({
            revision: row.revision,
            actorId: row.actor_id,
            occurredAt: row.occurred_at,
            previousContent: row.previous_content,
            correctedContent: row.corrected_content,
            justification: row.justification,
          })),
          nextCursor: rows.length > 50 ? page[page.length - 1].revision : null,
        };
      });
      if (result.status === "unauthorized") {
        response.status(401).end();
        return;
      }
      if (result.status === "not-found") {
        response.status(404).end();
        return;
      }
      if (result.status === "invalid") {
        response.status(400).end();
        return;
      }
      sendAuthJson(response, 200, {
        items: result.items,
        nextCursor: result.nextCursor,
      });
    },
  );
  for (const path of [
    "/civil/:id/historical-corrections/history",
    "/civil/:id/historical-corrections/history/page/:cursor",
  ]) {
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(get, listCivilHistoricalCorrections);
  }

  router
    .route("/civil/:id/cancel")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const { id } = request.params;
        if (typeof id !== "string") {
          response.status(400).end();
          return;
        }
        const result = await cancelCivil(
          prisma,
          token,
          id,
          request.body,
          clock,
        );
        switch (result.status) {
          case "applied":
          case "replayed":
            sendAuthJson(response, 200, { version: result.version });
            return;
          case "invalid":
            response.status(400).end();
            return;
          case "unauthorized":
            response.status(401).end();
            return;
          case "not-found":
            response.status(404).end();
            return;
          case "version-conflict":
            response.status(412).end();
            return;
          case "state-conflict":
          case "idempotency-conflict":
            response.status(409).end();
            return;
          case "unavailable":
            response.status(503).end();
            return;
        }
      }),
    );

  router
    .route("/civil/:id/dates")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const { id } = request.params;
        if (typeof id !== "string") {
          response.status(400).end();
          return;
        }
        const result = await changeCivilDates(
          prisma,
          token,
          id,
          request.body,
          clock,
        );
        switch (result.status) {
          case "applied":
          case "replayed":
            sendAuthJson(response, 200, { version: result.version });
            return;
          case "invalid":
            response.status(400).end();
            return;
          case "unauthorized":
            response.status(401).end();
            return;
          case "not-found":
            response.status(404).end();
            return;
          case "version-conflict":
            response.status(412).end();
            return;
          case "state-conflict":
          case "idempotency-conflict":
            response.status(409).end();
            return;
          case "unavailable":
            response.status(503).end();
            return;
        }
      }),
    );

  router
    .route("/civil/:id/complete")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const { id } = request.params;
        if (typeof id !== "string") {
          response.status(400).end();
          return;
        }
        const result = await completeCivil(
          prisma,
          token,
          id,
          request.body,
          clock,
        );
        switch (result.status) {
          case "applied":
          case "replayed":
            sendAuthJson(response, 200, { version: result.version });
            return;
          case "invalid":
            response.status(400).end();
            return;
          case "unauthorized":
            response.status(401).end();
            return;
          case "not-found":
            response.status(404).end();
            return;
          case "version-conflict":
            response.status(412).end();
            return;
          case "state-conflict":
          case "idempotency-conflict":
            response.status(409).end();
            return;
          case "unavailable":
            response.status(503).end();
            return;
        }
      }),
    );

  router
    .route("/civil/:id/completion")
    .options(handleAuthPreflight(origin, "GET"))
    .get(
      get,
      handle(async (request, response) => {
        const id = uuid.safeParse(request.params.id);
        if (!id.success) {
          response.status(400).end();
          return;
        }
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const result = await prisma.$transaction(async (tx) => {
          const actor = await authenticateAccessToken(tx, token, clock);
          if (!actor) return { status: "unauthorized" as const };
          const [appointment] = await tx.$queryRaw<
            Array<{ id: string }>
          >`SELECT id FROM civil_appointments WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid FOR SHARE`;
          if (!appointment) return { status: "not-found" as const };
          const [completion] = await tx.$queryRaw<
            Array<{
              actor_id: string;
              appointment_version: number;
              completed_at: Date;
            }>
          >`
        SELECT actor_id, appointment_version, completed_at FROM civil_appointment_completions WHERE appointment_id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid`;
          const current = await authenticateAccessToken(tx, token, clock);
          if (!current || current.sessionId !== actor.sessionId)
            return { status: "unauthorized" as const };
          return {
            status: "ok" as const,
            completion: completion
              ? {
                  actorId: completion.actor_id,
                  version: completion.appointment_version,
                  completedAt: completion.completed_at,
                }
              : null,
          };
        });
        if (result.status === "unauthorized") {
          response.status(401).end();
          return;
        }
        if (result.status === "not-found") {
          response.status(404).end();
          return;
        }
        sendAuthJson(response, 200, { completion: result.completion });
      }),
    );

  const listCivilRevisions: RequestHandler = handle(
    async (request, response) => {
      const id = uuid.safeParse(request.params.id);
      const cursor =
        request.params.cursor === undefined
          ? null
          : z
              .string()
              .regex(/^[1-9][0-9]{0,9}$/)
              .transform(Number)
              .refine((value) => value <= 2147483647)
              .safeParse(request.params.cursor);
      if (!id.success || (cursor && !cursor.success)) {
        response.status(400).end();
        return;
      }
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      const result = await prisma.$transaction(async (tx) => {
        const actor = await authenticateAccessToken(tx, token, clock);
        if (!actor) return { status: "unauthorized" as const };
        const [appointment] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM civil_appointments WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid FOR SHARE
      `;
        if (!appointment) return { status: "not-found" as const };
        const before = cursor?.success ? cursor.data : 2147483648;
        if (cursor?.success) {
          const [anchor] = await tx.$queryRaw<Array<{ version: number }>>`
          SELECT version FROM civil_appointment_revisions WHERE appointment_id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid AND version = ${before}
        `;
          if (!anchor) return { status: "invalid" as const };
        }
        const rows = await tx.$queryRaw<
          Array<{
            version: number;
            actor_id: string;
            operation: string;
            occurred_at: Date;
            snapshot: unknown;
            category_names: string[];
          }>
        >`
        SELECT r.version, r.actor_id, r.operation, r.occurred_at, r.snapshot,
          ARRAY(SELECT c.name FROM civil_appointment_category_revisions h JOIN categories c ON c.id = h.category_id AND c.owner_id = h.owner_id
            WHERE h.appointment_id = r.appointment_id AND h.owner_id = r.owner_id AND h.revision = r.version ORDER BY c.name, c.id) AS category_names
        FROM civil_appointment_revisions r WHERE r.appointment_id = ${id.data}::uuid AND r.owner_id = ${actor.userId}::uuid AND r.version < ${before}::bigint
        ORDER BY r.version DESC LIMIT 51
      `;
        const current = await authenticateAccessToken(tx, token, clock);
        if (!current || current.sessionId !== actor.sessionId)
          return { status: "unauthorized" as const };
        const page = rows.slice(0, 50);
        return {
          status: "ok" as const,
          items: page.map((row) => ({
            version: row.version,
            actorId: row.actor_id,
            operation: row.operation,
            occurredAt: row.occurred_at,
            snapshot: row.snapshot,
            categoryNames: row.category_names,
          })),
          nextCursor: rows.length > 50 ? page[page.length - 1].version : null,
        };
      });
      if (result.status === "unauthorized") {
        response.status(401).end();
        return;
      }
      if (result.status === "not-found") {
        response.status(404).end();
        return;
      }
      if (result.status === "invalid") {
        response.status(400).end();
        return;
      }
      sendAuthJson(response, 200, {
        items: result.items,
        nextCursor: result.nextCursor,
      });
    },
  );
  for (const path of [
    "/civil/:id/revisions",
    "/civil/:id/revisions/page/:cursor",
  ]) {
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(get, listCivilRevisions);
  }

  router
    .route("/civil/:id/edit")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const { id } = request.params;
        if (typeof id !== "string") {
          response.status(400).end();
          return;
        }
        const result = await editOwnedCivilAppointment(
          prisma,
          token,
          id,
          request.body,
          clock,
        );
        switch (result.status) {
          case "applied":
          case "replayed":
            sendAuthJson(response, 200, { version: result.version });
            return;
          case "invalid":
            response.status(400).end();
            return;
          case "unauthorized":
            response.status(401).end();
            return;
          case "not-found":
            response.status(404).end();
            return;
          case "version-conflict":
            response.status(412).end();
            return;
          case "idempotency-conflict":
            response.status(409).end();
            return;
          case "unavailable":
            response.status(503).end();
            return;
        }
      }),
    );

  router
    .route("/civil/:id")
    .options(handleAuthPreflight(origin, "GET"))
    .get(
      get,
      handle(async (request, response) => {
        const id = uuid.safeParse(request.params.id);
        if (!id.success) {
          response.status(400).end();
          return;
        }
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const result = await prisma.$transaction(async (tx) => {
          const actor = await authenticateAccessToken(tx, token, clock);
          if (!actor) return { status: "unauthorized" as const };
          const [row] = await tx.$queryRaw<
            Array<{
              id: string;
              calendar_id: string;
              temporal_type: string;
              title: string;
              reason: string;
              place: string;
              address: string | null;
              modality: string;
              custom_modality_id: string | null;
              custom_modality_name: string | null;
              meeting_link: string | null;
              phone_number: string | null;
              priority: string;
              visibility: string;
              viewer_links: Record<string, number> | null;
              start_date: string;
              end_date: string | null;
              busy: boolean | null;
              cancelled_at: Date | null;
              completed_at: Date | null;
              version: number;
              category_ids: string[];
            }>
          >`
        SELECT id, calendar_id, temporal_type, title, reason, place, address, modality, custom_modality_id, custom_modality_name, meeting_link, phone_number, priority, visibility, viewer_links,
          to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(end_date, 'YYYY-MM-DD') AS end_date, busy, cancelled_at, completed_at, version,
          ARRAY(SELECT ac.category_id::text FROM civil_appointment_categories ac WHERE ac.appointment_id = a.id AND ac.owner_id = a.owner_id ORDER BY ac.category_id) AS category_ids
        FROM civil_appointments a WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid AND deleted_at IS NULL FOR SHARE
      `;
          if (!row) return { status: "not-found" as const };
          const [occurrence] = await tx.$queryRaw<
            Array<{
              series_id: string;
              ordinal: number;
              nominal_date: string;
              source_revision: number;
            }>
          >`
        SELECT series_id, ordinal, to_char(nominal_date, 'YYYY-MM-DD') AS nominal_date, source_revision
        FROM civil_recurrence_occurrences WHERE appointment_id = ${row.id}::uuid AND owner_id = ${actor.userId}::uuid FOR SHARE
      `;
          const current = await authenticateAccessToken(tx, token, clock);
          if (!current || current.sessionId !== actor.sessionId)
            return { status: "unauthorized" as const };
          return {
            status: "ok" as const,
            appointment: {
              id: row.id,
              calendarId: row.calendar_id,
              type: row.temporal_type,
              title: row.title,
              reason: row.reason,
              place: row.place,
              address: row.address,
              modality: row.modality,
              customModalityId: row.custom_modality_id,
              customModalityName: row.custom_modality_name,
              meetingLink: row.meeting_link,
              phoneNumber: row.phone_number,
              priority: row.priority,
              visibility: row.visibility,
              ...(row.viewer_links ? { viewerLinks: row.viewer_links } : {}),
              cancelledAt: row.cancelled_at,
              completedAt: row.completed_at,
              startDate: row.start_date,
              categoryIds: row.category_ids,
              recurrence: occurrence
                ? {
                    seriesId: occurrence.series_id,
                    ordinal: occurrence.ordinal,
                    nominalDate: occurrence.nominal_date,
                    sourceRevision: occurrence.source_revision,
                  }
                : null,
              ...(row.temporal_type === "ALL_DAY"
                ? { endDate: row.end_date, busy: row.busy }
                : {}),
              version: row.version,
            },
          };
        });
        if (result.status === "unauthorized") {
          response.status(401).end();
          return;
        }
        if (result.status === "not-found") {
          response.status(404).end();
          return;
        }
        sendAuthJson(response, 200, result.appointment);
      }),
    );

  const listDeleted: RequestHandler = handle(async (request, response) => {
    const token = readAppointmentAccessToken(request, channel);
    if (!token) {
      response.status(401).end();
      return;
    }
    const cursor = request.params.cursor ?? null;
    if (cursor !== null && typeof cursor !== "string") {
      response.status(400).end();
      return;
    }
    const result = await listRecoverableAppointments(
      prisma,
      token,
      cursor,
      clock,
    );
    if (result.status === "invalid") {
      response.status(400).end();
      return;
    }
    if (result.status === "unauthorized") {
      response.status(401).end();
      return;
    }
    sendAuthJson(response, 200, {
      items: result.items,
      nextCursor: result.nextCursor,
    });
  });
  for (const path of ["/deleted", "/deleted/page/:cursor"]) {
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(get, listDeleted);
  }

  router
    .route("/:id/historical-corrections")
    .options((request, response, next) =>
      handleAuthPreflight(
        origin,
        request.get("Access-Control-Request-Method") === "GET" ? "GET" : "POST",
      )(request, response, next),
    )
    .get(
      get,
      handle(async (request, response) => {
        const id = uuid.safeParse(request.params.id);
        if (!id.success) {
          response.status(400).end();
          return;
        }
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const result = await prisma.$transaction(async (tx) => {
          const actor = await authenticateAccessToken(tx, token, clock);
          if (!actor) return { status: "unauthorized" as const };
          const [appointment] = await tx.$queryRaw<
            Array<{
              historical_revision: number;
              version: number;
              title: string;
              reason: string;
              place: string;
              address: string | null;
              modality: string;
              meeting_link: string | null;
              phone_number: string | null;
            }>
          >`
          SELECT historical_revision, version, title, reason, place, address, modality, meeting_link, phone_number FROM timed_appointments WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid AND deleted_at IS NULL FOR SHARE
        `;
          if (!appointment) return { status: "not-found" as const };
          const current = await authenticateAccessToken(tx, token, clock);
          if (!current || current.sessionId !== actor.sessionId)
            return { status: "unauthorized" as const };
          return {
            status: "ok" as const,
            historicalRevision: appointment.historical_revision,
            version: appointment.version,
            title: appointment.title,
            reason: appointment.reason,
            place: appointment.place,
            address: appointment.address,
            modality: appointment.modality,
            meetingLink: appointment.meeting_link,
            phoneNumber: appointment.phone_number,
          };
        });
        if (result.status === "unauthorized") {
          response.status(401).end();
          return;
        }
        if (result.status === "not-found") {
          response.status(404).end();
          return;
        }
        sendAuthJson(response, 200, {
          historicalRevision: result.historicalRevision,
          version: result.version,
          title: result.title,
          reason: result.reason,
          place: result.place,
          address: result.address,
          modality: result.modality,
          meetingLink: result.meetingLink,
          phoneNumber: result.phoneNumber,
        });
      }),
    )
    .post(
      post,
      readAuthJson,
      handle(async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const { id } = request.params;
        if (typeof id !== "string") {
          response.status(400).end();
          return;
        }
        const result = await correctCompletedAppointment(
          prisma,
          token,
          id,
          request.body,
          clock,
        );
        switch (result.status) {
          case "applied":
          case "replayed":
            sendAuthJson(response, 200, {
              historicalRevision: result.historicalRevision,
            });
            return;
          case "invalid":
            response.status(400).end();
            return;
          case "unauthorized":
            response.status(401).end();
            return;
          case "not-found":
            response.status(404).end();
            return;
          case "version-conflict":
            response.status(412).end();
            return;
          case "state-conflict":
          case "idempotency-conflict":
            response.status(409).end();
            return;
          case "unavailable":
            response.status(503).end();
            return;
        }
      }),
    );

  const listHistoricalCorrections: RequestHandler = handle(
    async (request, response) => {
      const id = uuid.safeParse(request.params.id);
      const cursor =
        request.params.cursor === undefined
          ? null
          : z
              .string()
              .regex(/^[1-9][0-9]{0,9}$/)
              .transform(Number)
              .refine((value) => value <= 2147483647)
              .safeParse(request.params.cursor);
      if (!id.success || (cursor && !cursor.success)) {
        response.status(400).end();
        return;
      }
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      const result = await prisma.$transaction(async (tx) => {
        const actor = await authenticateAccessToken(tx, token, clock);
        if (!actor) return { status: "unauthorized" as const };
        const [appointment] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM timed_appointments WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid FOR SHARE
      `;
        if (!appointment) return { status: "not-found" as const };
        const before = cursor?.success ? cursor.data : 2147483648;
        if (cursor?.success) {
          const [anchor] = await tx.$queryRaw<Array<{ revision: number }>>`
          SELECT revision FROM timed_appointment_historical_corrections
          WHERE appointment_id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid AND revision = ${before}
        `;
          if (!anchor) return { status: "invalid" as const };
        }
        const rows = await tx.$queryRaw<
          Array<{
            revision: number;
            actor_id: string;
            occurred_at: Date;
            previous_content: unknown;
            corrected_content: unknown;
            justification: string;
          }>
        >`
        SELECT revision, actor_id, occurred_at, previous_content, corrected_content, justification
        FROM timed_appointment_historical_corrections
        WHERE appointment_id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid AND revision < ${before}::bigint
        ORDER BY revision DESC LIMIT 51
      `;
        const current = await authenticateAccessToken(tx, token, clock);
        if (!current || current.sessionId !== actor.sessionId)
          return { status: "unauthorized" as const };
        const page = rows.slice(0, 50);
        return {
          status: "ok" as const,
          items: page.map((row) => ({
            revision: row.revision,
            actorId: row.actor_id,
            occurredAt: row.occurred_at,
            previousContent: row.previous_content,
            correctedContent: row.corrected_content,
            justification: row.justification,
          })),
          nextCursor: rows.length > 50 ? page[page.length - 1].revision : null,
        };
      });
      if (result.status === "unauthorized") {
        response.status(401).end();
        return;
      }
      if (result.status === "not-found") {
        response.status(404).end();
        return;
      }
      if (result.status === "invalid") {
        response.status(400).end();
        return;
      }
      sendAuthJson(response, 200, {
        items: result.items,
        nextCursor: result.nextCursor,
      });
    },
  );
  for (const path of [
    "/:id/historical-corrections/history",
    "/:id/historical-corrections/history/page/:cursor",
  ]) {
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(get, listHistoricalCorrections);
  }

  const listAppointmentEvents: RequestHandler = handle(
    async (request, response) => {
      const id = uuid.safeParse(request.params.id);
      const cursor =
        request.params.cursor === undefined
          ? null
          : uuid.safeParse(request.params.cursor);
      if (!id.success || (cursor && !cursor.success)) {
        response.status(400).end();
        return;
      }
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      const result = await prisma.$transaction(async (tx) => {
        const actor = await authenticateAccessToken(tx, token, clock);
        if (!actor) return { status: "unauthorized" as const };
        const [appointment] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM timed_appointments WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid FOR SHARE
      `;
        if (!appointment) return { status: "not-found" as const };
        const cursorId = cursor?.success ? cursor.data : null;
        let cursorTime: Date | null = null;
        if (cursorId) {
          const [anchor] = await tx.$queryRaw<Array<{ occurred_at: Date }>>`
          SELECT occurred_at FROM timed_appointment_audit WHERE id = ${cursorId}::uuid
            AND appointment_id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid
        `;
          if (!anchor) return { status: "invalid" as const };
          cursorTime = anchor.occurred_at;
        }
        const rows = await tx.$queryRaw<
          Array<{
            id: string;
            actor_id: string;
            operation: string;
            occurred_at: Date;
          }>
        >`
        SELECT id, actor_id, operation, occurred_at FROM timed_appointment_audit
        WHERE appointment_id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid
          AND (${cursorTime}::timestamptz IS NULL OR (occurred_at, id) < (${cursorTime}::timestamptz, ${cursorId}::uuid))
        ORDER BY occurred_at DESC, id DESC LIMIT 51
      `;
        const current = await authenticateAccessToken(tx, token, clock);
        if (!current || current.sessionId !== actor.sessionId)
          return { status: "unauthorized" as const };
        const page = rows.slice(0, 50);
        return {
          status: "ok" as const,
          items: page.map((row) => ({
            id: row.id,
            actorId: row.actor_id,
            operation: row.operation,
            occurredAt: row.occurred_at,
          })),
          nextCursor: rows.length > 50 ? page[page.length - 1].id : null,
        };
      });
      if (result.status === "unauthorized") {
        response.status(401).end();
        return;
      }
      if (result.status === "not-found") {
        response.status(404).end();
        return;
      }
      if (result.status === "invalid") {
        response.status(400).end();
        return;
      }
      sendAuthJson(response, 200, {
        items: result.items,
        nextCursor: result.nextCursor,
      });
    },
  );
  for (const path of ["/:id/events", "/:id/events/page/:cursor"]) {
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(get, listAppointmentEvents);
  }

  const listRevisions: RequestHandler = handle(async (request, response) => {
    const id = uuid.safeParse(request.params.id);
    const cursor =
      request.params.cursor === undefined
        ? null
        : z
            .string()
            .regex(/^[1-9][0-9]{0,9}$/)
            .transform(Number)
            .refine((n) => n <= 2147483647)
            .safeParse(request.params.cursor);
    if (!id.success || (cursor && !cursor.success)) {
      response.status(400).end();
      return;
    }
    const token = readAppointmentAccessToken(request, channel);
    if (!token) {
      response.status(401).end();
      return;
    }
    const result = await prisma.$transaction(async (tx) => {
      const actor = await authenticateAccessToken(tx, token, clock);
      if (!actor) return { status: "unauthorized" as const };
      const [appointment] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM timed_appointments WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid FOR SHARE
      `;
      if (!appointment) return { status: "not-found" as const };
      const before = cursor?.success ? cursor.data : 2147483648;
      const rows = await tx.$queryRaw<
        Array<{
          version: number;
          actor_id: string;
          operation: string;
          occurred_at: Date;
          snapshot: unknown;
          category_names: string[] | null;
        }>
      >`
        SELECT r.version, r.actor_id, r.operation, r.occurred_at, r.snapshot,
          CASE WHEN history.revision IS NULL THEN NULL ELSE ARRAY(
            SELECT c.name FROM timed_appointment_category_revisions h
            JOIN categories c ON c.id = h.category_id AND c.owner_id = h.owner_id
            WHERE h.appointment_id = r.appointment_id AND h.owner_id = r.owner_id AND h.revision = history.revision
            ORDER BY c.name, c.id
          ) END AS category_names
        FROM timed_appointment_revisions r
        LEFT JOIN LATERAL (SELECT MAX(s.revision) AS revision FROM timed_appointment_category_sets s
          WHERE s.appointment_id = r.appointment_id AND s.owner_id = r.owner_id AND s.revision <= r.version) history ON TRUE
        WHERE r.appointment_id = ${id.data}::uuid AND r.owner_id = ${actor.userId}::uuid AND r.version < ${before}::bigint
        ORDER BY r.version DESC LIMIT 51
      `;
      const current = await authenticateAccessToken(tx, token, clock);
      if (!current || current.sessionId !== actor.sessionId)
        return { status: "unauthorized" as const };
      const page = rows.slice(0, 50);
      return {
        status: "ok" as const,
        items: page.map((row) => ({
          version: row.version,
          actorId: row.actor_id,
          operation: row.operation,
          occurredAt: row.occurred_at,
          snapshot: row.snapshot,
          categoryNames: row.category_names,
        })),
        nextCursor: rows.length > 50 ? page[page.length - 1].version : null,
      };
    });
    if (result.status === "unauthorized") {
      response.status(401).end();
      return;
    }
    if (result.status === "not-found") {
      response.status(404).end();
      return;
    }
    sendAuthJson(response, 200, {
      items: result.items,
      nextCursor: result.nextCursor,
    });
  });
  for (const path of ["/:id/revisions", "/:id/revisions/page/:cursor"]) {
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(get, listRevisions);
  }

  router
    .route("/:id")
    .options(handleAuthPreflight(origin, "GET"))
    .get(
      get,
      handle(async (request, response) => {
        const id = uuid.safeParse(request.params.id);
        if (!id.success) {
          response.status(400).end();
          return;
        }
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const result = await prisma.$transaction(async (tx) => {
          const actor = await authenticateAccessToken(tx, token, clock);
          if (!actor) return { status: "unauthorized" as const };
          const rows = await tx.$queryRaw<
            Array<{
              id: string;
              calendar_id: string;
              title: string;
              reason: string;
              place: string;
              address: string | null;
              modality: string;
              custom_modality_id: string | null;
              custom_modality_name: string | null;
              meeting_link: string | null;
              phone_number: string | null;
              priority: string;
              visibility: string;
              time_zone: string;
              starts_at: Date;
              ends_at: Date | null;
              cancelled_at: Date | null;
              completed_at: Date | null;
              completion_revision: number;
              version: number;
            }>
          >`
        SELECT id, calendar_id, title, reason, place, address, modality, custom_modality_id, custom_modality_name, meeting_link, phone_number, priority,
               visibility, time_zone, starts_at, ends_at, cancelled_at, completed_at, completion_revision, version
        FROM timed_appointments WHERE id = ${id.data}::uuid
          AND owner_id = ${actor.userId}::uuid AND deleted_at IS NULL FOR SHARE
      `;
          const current = await authenticateAccessToken(tx, token, clock);
          if (
            !current ||
            current.sessionId !== actor.sessionId ||
            current.userId !== actor.userId
          )
            return { status: "unauthorized" as const };
          if (!rows[0]) return { status: "not-found" as const };
          const row = rows[0];
          const appointment = {
            id: row.id,
            calendarId: row.calendar_id,
            title: row.title,
            reason: row.reason,
            place: row.place,
            address: row.address,
            modality: row.modality,
            customModalityId: row.custom_modality_id,
            customModalityName: row.custom_modality_name,
            meetingLink: row.meeting_link,
            phoneNumber: row.phone_number,
            priority: row.priority,
            visibility: row.visibility,
            timeZone: row.time_zone,
            startsAt: row.starts_at,
            endsAt: row.ends_at,
            cancelledAt: row.cancelled_at,
            completedAt: row.completed_at,
            completionRevision: row.completion_revision,
            version: row.version,
          };
          return {
            status: "ok" as const,
            representation: createOwnedRepresentation(
              "owned-timed-detail-v1",
              actor,
              appointment,
            ),
          };
        });
        if (result.status === "unauthorized") {
          response.status(401).end();
          return;
        }
        if (result.status === "not-found") {
          response.status(404).end();
          return;
        }
        sendOwnedRepresentation(
          request,
          response,
          origin,
          result.representation,
        );
      }),
    );
  const listAssignments: RequestHandler = handle(async (request, response) => {
    const token = readAppointmentAccessToken(request, channel);
    if (!token) {
      response.status(401).end();
      return;
    }
    const { id } = request.params;
    const cursor = request.params.cursor ?? null;
    if (
      typeof id !== "string" ||
      (cursor !== null && typeof cursor !== "string")
    ) {
      response.status(400).end();
      return;
    }
    const result = await listAppointmentAssignments(
      prisma,
      token,
      id,
      cursor,
      clock,
    );
    if (result.status === "invalid") {
      response.status(400).end();
      return;
    }
    if (result.status === "unauthorized") {
      response.status(401).end();
      return;
    }
    if (result.status === "not-found") {
      response.status(404).end();
      return;
    }
    sendAuthJson(response, 200, {
      revision: result.revision,
      items: result.items,
      nextCursor: result.nextCursor,
    });
  });
  for (const path of ["/:id/assignments", "/:id/assignments/page/:cursor"]) {
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(get, listAssignments);
  }

  router
    .route("/:id/privatization-preview")
    .options(handleAuthPreflight(origin, "GET"))
    .get(
      get,
      handle(async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const { id } = request.params;
        if (typeof id !== "string") {
          response.status(400).end();
          return;
        }
        const result = await previewPrivatization(prisma, token, id, clock);
        switch (result.status) {
          case "ok":
            sendAuthJson(response, 200, {
              version: result.version,
              removedAssignments: result.removedAssignments,
              viewerLinks: result.viewerLinks,
              impactToken: result.impactToken,
            });
            return;
          case "invalid":
            response.status(400).end();
            return;
          case "unauthorized":
            response.status(401).end();
            return;
          case "not-found":
            response.status(404).end();
            return;
          case "state-conflict":
            sendAuthJson(response, 409, { code: "STATE_CONFLICT" });
            return;
        }
      }),
    );
  router
    .route("/:id/privatize")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const { id } = request.params;
        if (typeof id !== "string") {
          response.status(400).end();
          return;
        }
        const result = await privatizeAppointment(
          prisma,
          token,
          id,
          request.body,
          clock,
        );
        switch (result.status) {
          case "applied":
          case "replayed":
            sendAuthJson(response, 200, { version: result.version });
            return;
          case "invalid":
            response.status(400).end();
            return;
          case "unauthorized":
            response.status(401).end();
            return;
          case "not-found":
            response.status(404).end();
            return;
          case "unavailable":
            sendAuthJson(response, 503, { code: "PRIVATIZATION_UNAVAILABLE" });
            return;
          case "version-conflict":
            response.status(412).end();
            return;
          case "impact-changed":
            sendAuthJson(response, 409, { code: "IMPACT_CHANGED" });
            return;
          case "state-conflict":
            sendAuthJson(response, 409, { code: "STATE_CONFLICT" });
            return;
          case "idempotency-conflict":
            sendAuthJson(response, 409, { code: "IDEMPOTENCY_CONFLICT" });
            return;
        }
      }),
    );

  router
    .route("/:id/share")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const { id } = request.params;
        if (typeof id !== "string") {
          response.status(400).end();
          return;
        }
        const result = await shareAppointment(
          prisma,
          token,
          id,
          request.body,
          clock,
        );
        switch (result.status) {
          case "applied":
          case "replayed":
            sendAuthJson(response, 200, { version: result.version });
            return;
          case "invalid":
            response.status(400).end();
            return;
          case "unauthorized":
            response.status(401).end();
            return;
          case "not-found":
            response.status(404).end();
            return;
          case "unavailable":
            sendAuthJson(response, 503, { code: "SHARING_UNAVAILABLE" });
            return;
          case "version-conflict":
            response.status(412).end();
            return;
          case "state-conflict":
            sendAuthJson(response, 409, { code: "STATE_CONFLICT" });
            return;
          case "idempotency-conflict":
            sendAuthJson(response, 409, { code: "IDEMPOTENCY_CONFLICT" });
            return;
        }
      }),
    );

  router
    .route("/:id/assign")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(async (request, response) => {
        const id = uuid.safeParse(request.params.id);
        if (!id.success) {
          response.status(400).end();
          return;
        }
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const result = await assignAppointment(
          prisma,
          token,
          id.data,
          request.body,
          clock,
        );
        switch (result.status) {
          case "assigned":
          case "replayed":
            sendAuthJson(response, 200, { version: result.version });
            return;
          case "invalid":
            response.status(400).end();
            return;
          case "unauthorized":
            response.status(401).end();
            return;
          case "not-found":
            response.status(404).end();
            return;
          case "unavailable":
            sendAuthJson(response, 503, { code: "ASSIGNMENT_UNAVAILABLE" });
            return;
          case "version-conflict":
            response.status(412).end();
            return;
          case "state-conflict":
            sendAuthJson(response, 409, { code: "STATE_CONFLICT" });
            return;
          case "idempotency-conflict":
            sendAuthJson(response, 409, { code: "IDEMPOTENCY_CONFLICT" });
            return;
        }
      }),
    );

  router
    .route("/:id/assignments/:assignmentId/remove")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const { id, assignmentId } = request.params;
        if (typeof id !== "string" || typeof assignmentId !== "string") {
          response.status(400).end();
          return;
        }
        const result = await removeAppointmentAssignment(
          prisma,
          token,
          id,
          assignmentId,
          request.body,
          clock,
        );
        switch (result.status) {
          case "removed":
          case "replayed":
            sendAuthJson(response, 200, { version: result.version });
            return;
          case "invalid":
            response.status(400).end();
            return;
          case "unauthorized":
            response.status(401).end();
            return;
          case "not-found":
            response.status(404).end();
            return;
          case "unavailable":
            sendAuthJson(response, 503, {
              code: "ASSIGNMENT_REMOVAL_UNAVAILABLE",
            });
            return;
          case "version-conflict":
            response.status(412).end();
            return;
          case "state-conflict":
            sendAuthJson(response, 409, { code: "STATE_CONFLICT" });
            return;
          case "idempotency-conflict":
            sendAuthJson(response, 409, { code: "IDEMPOTENCY_CONFLICT" });
            return;
        }
      }),
    );

  router
    .route("/:id/complete")
    .options(handleAuthPreflight(origin, "POST"))
    .post(
      post,
      readAuthJson,
      handle(async (request, response) => {
        const id = uuid.safeParse(request.params.id);
        if (!id.success) {
          response.status(400).end();
          return;
        }
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const result = await completeUnassignedAppointment(
          prisma,
          token,
          id.data,
          request.body,
          clock,
        );
        switch (result.status) {
          case "completed":
          case "replayed":
            sendAuthJson(response, 200, {
              version: result.version,
              completionRevision: result.completionRevision,
            });
            return;
          case "invalid":
            response.status(400).end();
            return;
          case "unauthorized":
            response.status(401).end();
            return;
          case "not-found":
            response.status(404).end();
            return;
          case "unavailable":
            sendAuthJson(response, 503, { code: "COMPLETION_UNAVAILABLE" });
            return;
          case "version-conflict":
            response.status(412).end();
            return;
          case "state-conflict":
            sendAuthJson(response, 409, { code: "STATE_CONFLICT" });
            return;
          case "idempotency-conflict":
            sendAuthJson(response, 409, { code: "IDEMPOTENCY_CONFLICT" });
            return;
        }
      }),
    );
  router
    .route("/:id/deletion-preview")
    .options(handleAuthPreflight(origin, "GET"))
    .get(
      get,
      handle(async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const { id } = request.params;
        if (typeof id !== "string") {
          response.status(400).end();
          return;
        }
        const result = await previewAppointmentDeletion(
          prisma,
          token,
          id,
          clock,
        );
        if (result.status === "invalid") {
          response.status(400).end();
          return;
        }
        if (result.status === "unauthorized") {
          response.status(401).end();
          return;
        }
        if (result.status === "not-found") {
          response.status(404).end();
          return;
        }
        sendAuthJson(response, 200, {
          version: result.version,
          assignments: result.assignments,
          impactToken: result.impactToken,
        });
      }),
    );
  for (const action of ["DELETE", "RESTORE"] as const) {
    const path = action === "DELETE" ? "/:id/delete" : "/:id/restore";
    router
      .route(path)
      .options(handleAuthPreflight(origin, "POST"))
      .post(
        post,
        readAuthJson,
        handle(async (request, response) => {
          const id = uuid.safeParse(request.params.id);
          if (!id.success) {
            response.status(400).end();
            return;
          }
          const token = readAppointmentAccessToken(request, channel);
          if (!token) {
            response.status(401).end();
            return;
          }
          const result = await changeAppointmentDeletion(
            prisma,
            token,
            id.data,
            action,
            request.body,
            clock,
          );
          switch (result.status) {
            case "overlap":
              sendAuthJson(response, 409, {
                code: "OVERLAP_CONFIRMATION_REQUIRED",
                confirmationToken: result.confirmationToken,
              });
              return;
            case "applied":
            case "replayed":
              sendAuthJson(response, 200, { version: result.version });
              return;
            case "invalid":
              response.status(400).end();
              return;
            case "unauthorized":
              response.status(401).end();
              return;
            case "not-found":
              response.status(404).end();
              return;
            case "unavailable":
              sendAuthJson(response, 503, { code: "TRANSITION_UNAVAILABLE" });
              return;
            case "version-conflict":
              response.status(412).end();
              return;
            case "state-conflict":
              sendAuthJson(response, 409, { code: "STATE_CONFLICT" });
              return;
            case "idempotency-conflict":
              sendAuthJson(response, 409, { code: "IDEMPOTENCY_CONFLICT" });
              return;
          }
        }),
      );
  }
  for (const operation of ["EDIT", "CANCEL"] as const) {
    const path = operation === "EDIT" ? "/:id/edit" : "/:id/cancel";
    router
      .route(path)
      .options(handleAuthPreflight(origin, "POST"))
      .post(
        post,
        readAuthJson,
        handle(async (request, response) => {
          const id = uuid.safeParse(request.params.id);
          if (!id.success) {
            response.status(400).end();
            return;
          }
          const token = readAppointmentAccessToken(request, channel);
          if (!token) {
            response.status(401).end();
            return;
          }
          const result = await mutateOwnedTimedAppointment(
            prisma,
            token,
            id.data,
            operation,
            request.body,
            clock,
            verifyRecoverableRpo,
          );
          switch (result.status) {
            case "applied":
            case "replayed":
              sendAuthJson(response, 200, { version: result.version });
              return;
            case "invalid":
              response.status(400).end();
              return;
            case "unauthorized":
              response.status(401).end();
              return;
            case "not-found":
              response.status(404).end();
              return;
            case "unavailable":
              response.status(503).end();
              return;
            case "overlap":
              sendAuthJson(response, 409, {
                code: "OVERLAP_CONFIRMATION_REQUIRED",
                confirmationToken: result.confirmationToken,
              });
              return;
            case "version-conflict":
              response.status(412).end();
              return;
            case "state-conflict":
              sendAuthJson(response, 409, { code: "STATE_CONFLICT" });
              return;
            case "idempotency-conflict":
              sendAuthJson(response, 409, { code: "IDEMPOTENCY_CONFLICT" });
              return;
          }
        }),
      );
  }
  return router;
}
