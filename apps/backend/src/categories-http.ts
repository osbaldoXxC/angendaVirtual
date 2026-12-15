import type { PrismaClient } from "@prisma/client";
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import {
  getAuthWebOrigin,
  handleAuthPreflight,
  protectAuthRequest,
  readAuthJson,
  sendAuthJson,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import {
  createCategory,
  mutateCategory,
  setTimedAppointmentCategories,
} from "./categories.js";
import { authenticateAccessToken } from "./session-tokens.js";
import { readAppointmentAccessToken } from "./timed-appointment-http.js";

const uuid = z.uuid();
const initial = "00000000-0000-0000-0000-000000000000";
const limit = 50;

/** Owner-only catalog and appointment category operations. Mount before a body parser. */
export function createCategoriesRouter({
  prisma,
  clock,
  channel,
}: {
  prisma: PrismaClient;
  clock: () => Date;
  channel: AuthHttpChannel;
}) {
  const router = Router({ caseSensitive: true, strict: true });
  const origin = getAuthWebOrigin(channel),
    get = protectAuthRequest(origin, "GET"),
    post = protectAuthRequest(origin, "POST");
  const listDelegated: RequestHandler = async (request, response) => {
    const owner = uuid.safeParse(request.params.ownerId);
    const cursor = request.params.cursor
      ? uuid.safeParse(request.params.cursor)
      : null;
    if (!owner.success || (cursor && !cursor.success)) {
      response.status(400).end();
      return;
    }
    const token = readAppointmentAccessToken(request, channel);
    if (!token) {
      response.status(401).end();
      return;
    }
    try {
      const result = await prisma.$transaction(async (tx) => {
        const actor = await authenticateAccessToken(tx, token, clock);
        if (!actor) return { status: "unauthorized" as const };
        if (actor.userId === owner.data.toLowerCase())
          return { status: "not-found" as const };
        const [link] = await tx.$queryRaw<Array<{ status: string }>>`
          SELECT status::text AS status FROM owner_assistant_links
          WHERE owner_id = ${owner.data}::uuid AND assistant_id = ${actor.userId}::uuid FOR SHARE
        `;
        if (!link || link.status !== "ACTIVE") {
          const current = await authenticateAccessToken(tx, token, clock);
          return current?.sessionId === actor.sessionId
            ? { status: "not-found" as const }
            : { status: "unauthorized" as const };
        }
        if (cursor?.success) {
          const [anchor] = await tx.$queryRaw<
            Array<{ id: string }>
          >`SELECT id FROM categories WHERE id = ${cursor.data}::uuid AND owner_id = ${owner.data}::uuid AND retired_at IS NULL`;
          if (!anchor) return { status: "invalid" as const };
        }
        const rows = await tx.$queryRaw<
          Array<{ id: string; name: string; color: string; version: number }>
        >`
          SELECT id, name, color, version FROM categories WHERE owner_id = ${owner.data}::uuid AND retired_at IS NULL
            AND id > ${cursor?.success ? cursor.data : initial}::uuid ORDER BY id LIMIT ${limit + 1} FOR SHARE
        `;
        const current = await authenticateAccessToken(tx, token, clock);
        if (!current || current.sessionId !== actor.sessionId)
          return { status: "unauthorized" as const };
        const page = rows.slice(0, limit);
        return {
          status: "ok" as const,
          items: page,
          nextCursor: rows.length > limit ? page[page.length - 1].id : null,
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
    } catch {
      response.status(503).end();
    }
  };
  for (const path of ["/owner/:ownerId", "/owner/:ownerId/page/:cursor"])
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(get, listDelegated);
  const list: RequestHandler = async (request, response) => {
    const cursor = request.params.cursor
      ? uuid.safeParse(request.params.cursor)
      : null;
    if (cursor && !cursor.success) {
      response.status(400).end();
      return;
    }
    const token = readAppointmentAccessToken(request, channel);
    if (!token) {
      response.status(401).end();
      return;
    }
    try {
      const result = await prisma.$transaction(async (tx) => {
        const actor = await authenticateAccessToken(tx, token, clock);
        if (!actor) return { status: "unauthorized" as const };
        if (cursor?.success) {
          const [anchor] = await tx.$queryRaw<
            Array<{ id: string }>
          >`SELECT id FROM categories WHERE id = ${cursor.data}::uuid AND owner_id = ${actor.userId}::uuid AND retired_at IS NULL`;
          if (!anchor) return { status: "invalid" as const };
        }
        const rows = await tx.$queryRaw<
          Array<{ id: string; name: string; color: string; version: number }>
        >`
          SELECT id, name, color, version FROM categories WHERE owner_id = ${actor.userId}::uuid AND retired_at IS NULL
            AND id > ${cursor?.success ? cursor.data : initial}::uuid ORDER BY id LIMIT ${limit + 1}
        `;
        const current = await authenticateAccessToken(tx, token, clock);
        if (!current || current.sessionId !== actor.sessionId)
          return { status: "unauthorized" as const };
        const items = rows.slice(0, limit);
        return {
          status: "ok" as const,
          items,
          nextCursor: rows.length > limit ? items[items.length - 1].id : null,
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
    } catch {
      response.status(503).end();
    }
  };
  router
    .route("/")
    .options((request, response, next) =>
      handleAuthPreflight(
        origin,
        request.get("Access-Control-Request-Method") === "POST"
          ? "POST"
          : "GET",
      )(request, response, next),
    )
    .get(get, list)
    .post(post, readAuthJson, async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const result = await createCategory(prisma, token, request.body, clock);
        switch (result.status) {
          case "created":
          case "replayed":
            sendAuthJson(response, result.status === "created" ? 201 : 200, {
              id: result.id,
              version: result.version,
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
          case "name-conflict":
            sendAuthJson(response, 409, { code: "NAME_CONFLICT" });
            return;
          case "idempotency-conflict":
            sendAuthJson(response, 409, { code: "IDEMPOTENCY_CONFLICT" });
            return;
          case "unavailable":
            response.status(503).end();
            return;
        }
      } catch {
        response.status(503).end();
      }
    });
  router
    .route("/page/:cursor")
    .options(handleAuthPreflight(origin, "GET"))
    .get(get, list);
  for (const operation of ["EDIT", "RETIRE"] as const) {
    router
      .route(operation === "EDIT" ? "/:id/edit" : "/:id/retire")
      .options(handleAuthPreflight(origin, "POST"))
      .post(post, readAuthJson, async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        try {
          const result = await mutateCategory(
            prisma,
            token,
            request.params.id,
            operation,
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
              sendAuthJson(response, 503, { code: "CATEGORY_UNAVAILABLE" });
              return;
            case "version-conflict":
              response.status(412).end();
              return;
            case "state-conflict":
              sendAuthJson(response, 409, { code: "STATE_CONFLICT" });
              return;
            case "name-conflict":
              sendAuthJson(response, 409, { code: "NAME_CONFLICT" });
              return;
            case "idempotency-conflict":
              sendAuthJson(response, 409, { code: "IDEMPOTENCY_CONFLICT" });
              return;
          }
        } catch {
          response.status(503).end();
        }
      });
  }
  router
    .route("/appointments/:id")
    .options((request, response, next) =>
      handleAuthPreflight(
        origin,
        request.get("Access-Control-Request-Method") === "POST"
          ? "POST"
          : "GET",
      )(request, response, next),
    )
    .get(get, async (request, response) => {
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
      try {
        const result = await prisma.$transaction(async (tx) => {
          const actor = await authenticateAccessToken(tx, token, clock);
          if (!actor) return { status: "unauthorized" as const };
          const [appointment] = await tx.$queryRaw<Array<{ version: number }>>`
            SELECT version FROM timed_appointments WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid AND deleted_at IS NULL FOR SHARE
          `;
          if (!appointment) return { status: "not-found" as const };
          const items = await tx.$queryRaw<
            Array<{ id: string; name: string; color: string; retired: boolean }>
          >`
            SELECT c.id, c.name, c.color, c.retired_at IS NOT NULL AS retired FROM timed_appointment_categories ac
            JOIN categories c ON c.id = ac.category_id AND c.owner_id = ac.owner_id
            WHERE ac.owner_id = ${actor.userId}::uuid AND ac.appointment_id = ${id.data}::uuid ORDER BY c.id
          `;
          const current = await authenticateAccessToken(tx, token, clock);
          if (!current || current.sessionId !== actor.sessionId)
            return { status: "unauthorized" as const };
          return { status: "ok" as const, version: appointment.version, items };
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
          version: result.version,
          items: result.items,
        });
      } catch {
        response.status(503).end();
      }
    })
    .post(post, readAuthJson, async (request, response) => {
      const token = readAppointmentAccessToken(request, channel);
      if (!token) {
        response.status(401).end();
        return;
      }
      try {
        const result = await setTimedAppointmentCategories(
          prisma,
          token,
          request.params.id,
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
            sendAuthJson(response, 409, { code: "STATE_CONFLICT" });
            return;
          case "idempotency-conflict":
            sendAuthJson(response, 409, { code: "IDEMPOTENCY_CONFLICT" });
            return;
          case "unavailable":
            response.status(503).end();
            return;
        }
      } catch {
        response.status(503).end();
      }
    });
  return router;
}
