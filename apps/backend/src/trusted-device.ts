import type { Prisma } from "@prisma/client";
import type { Response } from "express";
import { digestOpaqueToken, generateOpaqueToken } from "./opaque-token.js";
import {
  issueAuthenticatedSession,
  listOwnedActiveSessions,
} from "./session-tokens.js";
import type { LoginCompletionResult } from "./complete-login.js";

const lifetime = 365 * 24 * 60 * 60_000;
const cookie = "__Host-agenda_verified";
export type DeviceEnrollment = { channel: "web" | "mobile"; token: string };
export function enrollment(
  response: Response,
  web: boolean,
): DeviceEnrollment | undefined {
  if (response.req.get("X-Agenda-Remember") !== "1") return;
  return { channel: web ? "web" : "mobile", token: generateOpaqueToken() };
}
export function deliverDevice(response: Response, device?: DeviceEnrollment) {
  if (!device) return;
  if (device.channel === "web")
    response.cookie(cookie, device.token, {
      maxAge: lifetime,
      secure: true,
      httpOnly: true,
      path: "/",
      sameSite: "strict",
    });
  else response.set("X-Agenda-Device", device.token);
}
export async function registerDevice(
  tx: Prisma.TransactionClient,
  userId: string,
  device: DeviceEnrollment,
  now: Date,
) {
  await tx.verifiedDevice.deleteMany({
    where: { userId, expiresAt: { lte: now } },
  });
  await tx.verifiedDevice.create({
    data: {
      digest: digestOpaqueToken(device.token),
      userId,
      channel: device.channel,
      expiresAt: new Date(now.getTime() + lifetime),
    },
  });
}
export type DeviceAttempt = {
  device: DeviceEnrollment;
  digest: string;
  selectedSessionId: string | null;
  complete: (result: LoginCompletionResult) => void;
};
export function deviceAttempt(
  response: Response,
  web: boolean,
  selectedSessionId: string | null,
  complete: DeviceAttempt["complete"],
): DeviceAttempt | undefined {
  const device = enrollment(response, web);
  if (!device) return;
  const matches = web
    ? (response.req.headers.cookie ?? "")
        .split(";")
        .map((v) => v.trim())
        .filter((v) => v.startsWith(cookie + "="))
        .map((v) => v.slice(cookie.length + 1))
    : [response.req.get("X-Agenda-Device")];
  if (matches.length !== 1 || !matches[0]) return;
  try {
    return {
      device,
      digest: digestOpaqueToken(matches[0]),
      selectedSessionId,
      complete,
    };
  } catch {
    return;
  }
}
// The caller already checked the password and locked the current credential.
export async function loginOnVerifiedDevice(
  tx: Prisma.TransactionClient,
  userId: string,
  attempt: DeviceAttempt,
  now: Date,
): Promise<LoginCompletionResult | null> {
  const where = {
    digest: attempt.digest,
    userId,
    channel: attempt.device.channel,
    expiresAt: { gt: now },
  };
  if (!(await tx.verifiedDevice.findFirst({ where, select: { userId: true } })))
    return null;
  const session = await issueAuthenticatedSession(
    tx,
    userId,
    attempt.selectedSessionId,
    now,
  );
  if (session.status === "selection-required")
    return {
      status: session.status,
      sessions: await listOwnedActiveSessions(tx, userId, now),
    };
  if (session.status !== "issued") return { status: "invalid-selection" };
  const removed = await tx.verifiedDevice.deleteMany({ where });
  if (removed.count !== 1) throw Error("Device changed");
  await registerDevice(tx, userId, attempt.device, now);
  return session;
}
