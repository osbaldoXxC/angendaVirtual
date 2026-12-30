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
import { authenticateAccessToken } from "./session-tokens.js";
import { readAppointmentAccessToken } from "./timed-appointment-http.js";
import { mutateCustomModality } from "./custom-modalities.js";
const uuid = z.uuid().transform((v) => v.toLowerCase());
export function createCustomModalitiesRouter({
  prisma,
  clock,
  channel,
}: {
  prisma: PrismaClient;
  clock: () => Date;
  channel: AuthHttpChannel;
}) {
  const router = Router({ caseSensitive: true, strict: true }),
    origin = getAuthWebOrigin(channel),
    get = protectAuthRequest(origin, "GET"),
    post = protectAuthRequest(origin, "POST");
  const retired: RequestHandler = async (request, response) => {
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
    try {
      const result = await prisma.$transaction(async (tx) => {
        const actor = await authenticateAccessToken(tx, token, clock);
        if (!actor) return { status: "unauthorized" as const };
        if (cursor?.success) {
          const [anchor] = await tx.$queryRaw<
            Array<{ id: string }>
          >`SELECT id FROM custom_modalities WHERE id = ${cursor.data}::uuid AND owner_id = ${actor.userId}::uuid AND retired_at IS NOT NULL`;
          if (!anchor) return { status: "invalid" as const };
        }
        const rows = await tx.$queryRaw<
          Array<{ id: string; name: string; retired_at: Date }>
        >`SELECT id, name, retired_at FROM custom_modalities WHERE owner_id = ${actor.userId}::uuid AND retired_at IS NOT NULL AND id > ${cursor?.success ? cursor.data : "00000000-0000-0000-0000-000000000000"}::uuid ORDER BY id LIMIT 51 FOR SHARE`;
        const current = await authenticateAccessToken(tx, token, clock);
        if (!current || current.sessionId !== actor.sessionId)
          return { status: "unauthorized" as const };
        const page = rows.slice(0, 50);
        return {
          status: "ok" as const,
          items: page.map((r) => ({
            id: r.id,
            name: r.name,
            retiredAt: r.retired_at,
          })),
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
    } catch {
      response.status(503).end();
    }
  };
  for (const path of ["/me/retired", "/me/retired/page/:cursor"])
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(get, retired);
  const history: RequestHandler = async (request, response) => {
    const id = uuid.safeParse(request.params.id),
      cursor =
        request.params.cursor === undefined
          ? null
          : z
              .string()
              .regex(/^[1-9][0-9]{0,9}$/)
              .transform(Number)
              .refine((v) => v <= 2147483647)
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
    try {
      const result = await prisma.$transaction(async (tx) => {
        const actor = await authenticateAccessToken(tx, token, clock);
        if (!actor) return { status: "unauthorized" as const };
        const [modality] = await tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT id FROM custom_modalities WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid FOR SHARE`;
        if (!modality) return { status: "not-found" as const };
        const before = cursor?.success ? cursor.data : 2147483648;
        if (cursor?.success) {
          const [anchor] = await tx.$queryRaw<
            Array<{ version: number }>
          >`SELECT version FROM custom_modality_revisions WHERE modality_id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid AND version = ${before}`;
          if (!anchor) return { status: "invalid" as const };
        }
        const rows = await tx.$queryRaw<
          Array<{
            version: number;
            actor_id: string;
            operation: string;
            occurred_at: Date;
            name: string;
          }>
        >`SELECT version, actor_id, operation, occurred_at, snapshot->>'name' AS name FROM custom_modality_revisions WHERE modality_id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid AND version < ${before}::bigint ORDER BY version DESC LIMIT 51`;
        const current = await authenticateAccessToken(tx, token, clock);
        if (!current || current.sessionId !== actor.sessionId)
          return { status: "unauthorized" as const };
        const page = rows.slice(0, 50);
        return {
          status: "ok" as const,
          items: page.map((r) => ({
            version: r.version,
            actorId: r.actor_id,
            operation: r.operation,
            occurredAt: r.occurred_at,
            name: r.name,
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
    } catch {
      response.status(503).end();
    }
  };
  for (const path of ["/me/:id/history", "/me/:id/history/page/:cursor"])
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(get, history);
  const list: RequestHandler = async (request, response) => {
    const owner =
        request.params.ownerId === "me"
          ? null
          : uuid.safeParse(request.params.ownerId),
      cursor = request.params.cursor
        ? uuid.safeParse(request.params.cursor)
        : null;
    if ((owner && !owner.success) || (cursor && !cursor.success)) {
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
        const ownerValue = owner?.success ? owner.data : actor.userId;
        if (actor.userId !== ownerValue) {
          const [link] = await tx.$queryRaw<
            Array<{ status: string }>
          >`SELECT status::text AS status FROM owner_assistant_links WHERE owner_id = ${ownerValue}::uuid AND assistant_id = ${actor.userId}::uuid FOR SHARE`;
          if (!link || link.status !== "ACTIVE")
            return { status: "not-found" as const };
        }
        if (cursor?.success) {
          const [anchor] = await tx.$queryRaw<
            Array<{ id: string }>
          >`SELECT id FROM custom_modalities WHERE id = ${cursor.data}::uuid AND owner_id = ${ownerValue}::uuid AND retired_at IS NULL`;
          if (!anchor) return { status: "invalid" as const };
        }
        const rows = await tx.$queryRaw<
          Array<{ id: string; name: string; version: number }>
        >`SELECT id, name, version FROM custom_modalities WHERE owner_id = ${ownerValue}::uuid AND retired_at IS NULL AND id > ${cursor?.success ? cursor.data : "00000000-0000-0000-0000-000000000000"}::uuid ORDER BY id LIMIT 51 FOR SHARE`;
        const current = await authenticateAccessToken(tx, token, clock);
        if (!current || current.sessionId !== actor.sessionId)
          return { status: "unauthorized" as const };
        const items = rows.slice(0, 50);
        return {
          status: "ok" as const,
          items,
          nextCursor: rows.length > 50 ? items[items.length - 1].id : null,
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
  for (const path of ["/:ownerId", "/:ownerId/page/:cursor"])
    router
      .route(path)
      .options(handleAuthPreflight(origin, "GET"))
      .get(get, list);
  for (const operation of ["CREATE", "EDIT", "RETIRE"] as const) {
    const path =
      operation === "CREATE"
        ? "/:ownerId/create"
        : operation === "EDIT"
          ? "/:ownerId/:id/edit"
          : "/:ownerId/:id/retire";
    router
      .route(path)
      .options(handleAuthPreflight(origin, "POST"))
      .post(post, readAuthJson, async (request, response) => {
        const token = readAppointmentAccessToken(request, channel);
        if (!token) {
          response.status(401).end();
          return;
        }
        const { ownerId } = request.params;
        const id =
          operation === "CREATE" || !("id" in request.params)
            ? null
            : request.params.id;
        if (operation !== "CREATE" && typeof id !== "string") {
          response.status(400).end();
          return;
        }
        try {
          const result = await mutateCustomModality(
            prisma,
            token,
            ownerId === "me" ? null : ownerId,
            id,
            operation,
            request.body,
            clock,
          );
          switch (result.status) {
            case "applied":
            case "replayed":
              sendAuthJson(
                response,
                result.status === "applied" && operation === "CREATE"
                  ? 201
                  : 200,
                { id: result.id, version: result.version },
              );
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
            case "name-conflict":
            case "idempotency-conflict":
              response.status(409).end();
              return;
            case "unavailable":
              response.status(503).end();
              return;
          }
        } catch {
          response.status(503).end();
        }
      });
  }
  return router;
}
