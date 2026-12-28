import { isUtf8 } from "node:buffer";
import { Prisma, type PrismaClient } from "@prisma/client";
import { Router, json, type RequestHandler } from "express";
import sharp from "sharp";
import { z } from "zod";
import {
  getAuthWebOrigin,
  handleAuthPreflight,
  protectAuthRequest,
  sendAuthJson,
  type AuthHttpChannel,
} from "./auth-http-boundary.js";
import { mutateCollaboration } from "./collaboration-mutation.js";
import { authenticateAccessToken } from "./session-tokens.js";
import { readAppointmentAccessToken } from "./timed-appointment-http.js";

export const profileChange = z.strictObject({
  sessionId: z.uuid(),
  version: z.number().int().min(0).max(2147483646),
  username: z
    .string()
    .trim()
    .regex(/^[a-zA-Z][a-zA-Z0-9_]{2,23}$/)
    .toLowerCase(),
  photo: z.string().min(16).max(174764).base64().nullable().optional(),
});

export async function profilePhoto(encoded: string) {
  const bytes = Buffer.from(encoded, "base64");
  if (
    bytes.length > 131072 ||
    bytes.subarray(0, 4).toString("latin1") !== "RIFF" ||
    bytes.subarray(8, 12).toString("latin1") !== "WEBP" ||
    bytes.readUInt32LE(4) !== bytes.length - 8
  )
    throw Error("Invalid WebP");
  const image = sharp(bytes, {
    limitInputPixels: 512 * 512,
    failOn: "warning",
  });
  const meta = await image.metadata();
  if (
    meta.format !== "webp" ||
    meta.width !== 512 ||
    meta.height !== 512 ||
    (meta.pages ?? 1) !== 1
  )
    throw Error("Invalid portrait");
  // Re-encode decoded pixels; never retain the original bytes or EXIF.
  const photo = await image
    .clone()
    .webp({ quality: 82, alphaQuality: 80 })
    .toBuffer();
  const thumbnail = await image
    .clone()
    .resize(128, 128)
    .webp({ quality: 78, alphaQuality: 72 })
    .toBuffer();
  if (photo.length > 131072 || thumbnail.length > 16384)
    throw Error("Large portrait");
  return { photo: new Uint8Array(photo), thumbnail: new Uint8Array(thumbnail) };
}

export async function readProfile(
  db: PrismaClient,
  token: unknown,
  clock: () => Date,
) {
  return db.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return null;
    const row = await tx.userProfile.findUnique({
      where: { userId: actor.userId },
      select: { username: true, version: true, photo: true },
    });
    const current = await authenticateAccessToken(tx, token, clock);
    if (current?.sessionId !== actor.sessionId) return null;
    return {
      sessionId: actor.sessionId,
      username: row?.username ?? null,
      version: row?.version ?? 0,
      photo: row?.photo ? Buffer.from(row.photo).toString("base64") : null,
    };
  });
}

export async function updateProfile(
  db: PrismaClient,
  token: unknown,
  body: unknown,
  clock: () => Date,
) {
  const parsed = profileChange.safeParse(body);
  if (!parsed.success) return { status: "invalid" } as const;
  const input = parsed.data;
  let pictures:
    | {
        photo: Uint8Array<ArrayBuffer> | null;
        thumbnail: Uint8Array<ArrayBuffer> | null;
      }
    | undefined;
  if (typeof input.photo === "string") {
    const actor = await db.$transaction((tx) =>
      authenticateAccessToken(tx, token, clock),
    );
    if (actor?.sessionId !== input.sessionId)
      return { status: "unauthorized" } as const;
    try {
      pictures = await profilePhoto(input.photo);
    } catch {
      return { status: "invalid" } as const;
    }
  } else if (input.photo === null) pictures = { photo: null, thumbnail: null };
  try {
    return await mutateCollaboration(db, async (tx, admit) => {
      const actor = await authenticateAccessToken(tx, token, clock);
      if (actor?.sessionId !== input.sessionId)
        return { status: "unauthorized" } as const;
      await admit();
      const userId = actor.userId;
      await tx.$queryRaw`SELECT id FROM users WHERE id=${userId}::uuid FOR UPDATE`;
      const current = await tx.userProfile.findUnique({
        where: { userId },
        select: { version: true },
      });
      if ((current?.version ?? 0) !== input.version)
        return { status: "stale" } as const;
      if (
        (await authenticateAccessToken(tx, token, clock))?.sessionId !==
        actor.sessionId
      )
        return { status: "unauthorized" } as const;
      const data = {
        username: input.username,
        ...pictures,
        version: input.version + 1,
      };
      if (current)
        await tx.userProfile.update({
          where: { userId },
          data,
          select: { version: true },
        });
      else
        await tx.userProfile.create({
          data: { userId, ...data },
          select: { version: true },
        });
      return { status: "ok" } as const;
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    )
      return { status: "taken" } as const;
    throw error;
  }
}

const parse = json({
  limit: "180kb",
  inflate: false,
  strict: true,
  verify: (_req, _res, bytes) => {
    if (!isUtf8(bytes)) throw Error("Invalid UTF-8");
  },
});
const read: RequestHandler = (req, res, next) => {
  if (!req.is("application/json")) {
    res.status(415).end();
    return;
  }
  parse(req, res, (error?: unknown) => {
    if (error)
      res
        .status(
          typeof error === "object" && "status" in error && error.status === 413
            ? 413
            : 400,
        )
        .end();
    else next();
  });
};
export function createUserProfileRouter({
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
  const handle: RequestHandler = async (req, res) => {
    const token = readAppointmentAccessToken(req, channel);
    if (!token) {
      res.status(401).end();
      return;
    }
    try {
      if (req.method === "GET") {
        const profile = await readProfile(prisma, token, clock);
        if (!profile) res.status(401).end();
        else sendAuthJson(res, 200, profile);
        return;
      }
      const result = await updateProfile(prisma, token, req.body, clock);
      const codes = {
        ok: 204,
        invalid: 400,
        unauthorized: 401,
        taken: 409,
        stale: 412,
        unavailable: 503,
      };
      res.status(codes[result.status]).end();
    } catch {
      res.status(503).end();
    }
  };
  router
    .route("/")
    .options(handleAuthPreflight(origin, "GET"))
    .get(protectAuthRequest(origin, "GET"), handle);
  router
    .route("/update")
    .options(handleAuthPreflight(origin, "POST"))
    .post(protectAuthRequest(origin, "POST"), read, handle);
  return router;
}
