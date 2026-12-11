import type { PrismaClient } from "@prisma/client";
import { authenticateAccessToken } from "./session-tokens.js";

/**
 * Deliberately disabled: revocation must atomically cancel pending requests and
 * return the assistant's outstanding duties to the owner, preserving other
 * assignees and history. The assignment model and its transfer transaction do
 * not exist yet. Do not mark a link revoked without performing those effects.
 */
export async function revokeAssistantLink(
  prisma: PrismaClient,
  accessToken: unknown,
  clock: () => Date,
): Promise<{ status: "unauthorized" | "unavailable" }> {
  return prisma.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    return { status: actor ? "unavailable" : "unauthorized" };
  });
}
