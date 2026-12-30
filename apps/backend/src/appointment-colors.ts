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
import { mutateCollaboration } from "./collaboration-mutation.js";
import { authenticateAccessToken } from "./session-tokens.js";
import { readAppointmentAccessToken } from "./timed-appointment-http.js";

const group = z.enum(["timed", "shared", "civil", "urgent"]);
const visual = z.literal("visual-accent");
const change = z.union([
  z.strictObject({ sessionId: z.uuid(), reset: z.literal(true) }),
  z.strictObject({
    sessionId: z.uuid(),
    target: z.literal("visual-wash"),
    wash: z.number().int().min(0).max(12),
  }),
  z.strictObject({
    sessionId: z.uuid(),
    target: z.union([group, visual, z.uuid().toLowerCase()]),
    color: z
      .string()
      .regex(/^#[a-fA-F0-9]{6}$/)
      .toLowerCase()
      .nullable(),
  }),
]);
type Preference = { target: string; color: string };

export async function readColors(
  prisma: PrismaClient,
  token: unknown,
  clock: () => Date,
) {
  return prisma.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return null;
    const colors = await tx.$queryRaw<Preference[]>`
      SELECT p.target, p.color FROM appointment_color_preferences p
      LEFT JOIN timed_appointments t ON t.id = p.timed_id AND t.owner_id = p.user_id
      LEFT JOIN civil_appointments c ON c.id = p.civil_id AND c.owner_id = p.user_id
      WHERE p.user_id = ${actor.userId}::uuid
        AND (p.timed_id IS NULL OR (t.id IS NOT NULL AND t.deleted_at IS NULL))
        AND (p.civil_id IS NULL OR (c.id IS NOT NULL AND c.deleted_at IS NULL))
      ORDER BY p.target`;
    const current = await authenticateAccessToken(tx, token, clock);
    return current?.sessionId === actor.sessionId
      ? {
          sessionId: actor.sessionId,
          colors: colors.map((item) =>
            item.target === "visual-wash"
              ? {
                  target: item.target,
                  wash: parseInt(item.color.slice(-2), 16),
                }
              : item,
          ),
        }
      : null;
  });
}

export async function updateColors(
  prisma: PrismaClient,
  token: unknown,
  body: unknown,
  clock: () => Date,
) {
  const parsed = change.safeParse(body);
  if (!parsed.success) return { status: "invalid" } as const;
  const input =
    "wash" in parsed.data
      ? {
          sessionId: parsed.data.sessionId,
          target: parsed.data.target,
          color: "#0000" + parsed.data.wash.toString(16).padStart(2, "0"),
        }
      : parsed.data;
  return mutateCollaboration(prisma, async (tx, admit) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor || actor.sessionId !== input.sessionId)
      return { status: "unauthorized" } as const;
    await admit();
    const user = actor.userId;
    // Serialize a reset with individual changes, even before the first preference exists.
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${user}::uuid FOR UPDATE`;
    let timed: string | null = null,
      civil: string | null = null;
    if (
      "target" in input &&
      !group.safeParse(input.target).success &&
      !visual.safeParse(input.target).success &&
      input.target !== "visual-wash"
    ) {
      const id = input.target;
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM timed_appointments
        WHERE owner_id = ${user}::uuid AND id = ${id}::uuid AND deleted_at IS NULL FOR SHARE`;
      if (rows.length) timed = id;
      else {
        const dates = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM civil_appointments
          WHERE owner_id = ${user}::uuid AND id = ${id}::uuid AND deleted_at IS NULL FOR SHARE`;
        if (!dates.length) return { status: "not-found" } as const;
        civil = id;
      }
    }
    const current = await authenticateAccessToken(tx, token, clock);
    if (current?.sessionId !== actor.sessionId)
      return { status: "unauthorized" } as const;
    if ("reset" in input) {
      await tx.$executeRaw`DELETE FROM appointment_color_preferences WHERE user_id = ${user}::uuid`;
    } else if (input.color === null) {
      await tx.$executeRaw`DELETE FROM appointment_color_preferences WHERE user_id = ${user}::uuid AND target = ${input.target}`;
    } else {
      await tx.$executeRaw`
        INSERT INTO appointment_color_preferences (user_id, target, color, timed_id, civil_id)
        VALUES (${user}::uuid, ${input.target}, ${input.color}, ${timed}::uuid, ${civil}::uuid)
        ON CONFLICT (user_id, target) DO UPDATE SET color = EXCLUDED.color`;
    }
    return { status: "ok" } as const;
  });
}

export function createAppointmentColorsRouter({
  prisma,
  clock,
  channel,
}: {
  prisma: PrismaClient;
  clock: () => Date;
  channel: AuthHttpChannel;
}) {
  const router = Router({ caseSensitive: true, strict: true });
  const origin = getAuthWebOrigin(channel);
  const handle: RequestHandler = async (request, response) => {
    const token = readAppointmentAccessToken(request, channel);
    if (!token) {
      response.status(401).end();
      return;
    }
    try {
      if (request.method === "GET") {
        const result = await readColors(prisma, token, clock);
        if (!result) response.status(401).end();
        else sendAuthJson(response, 200, result);
        return;
      }
      const result = await updateColors(prisma, token, request.body, clock);
      const codes = {
        ok: 204,
        invalid: 400,
        unauthorized: 401,
        "not-found": 404,
        unavailable: 503,
      };
      response.status(codes[result.status]).end();
    } catch {
      response.status(503).end();
    }
  };
  router
    .route("/")
    .options(handleAuthPreflight(origin, "GET"))
    .get(protectAuthRequest(origin, "GET"), handle);
  router
    .route("/update")
    .options(handleAuthPreflight(origin, "POST"))
    .post(protectAuthRequest(origin, "POST"), readAuthJson, handle);
  return router;
}
