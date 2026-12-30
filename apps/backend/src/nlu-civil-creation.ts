import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { createOwnedCivilAppointment } from "./civil-appointment-service.js";
import {
  matchesNluConfirmation,
  prepareNluProposal,
} from "./nlu-proposal-confirmation.js";
import { checkedCivilFields } from "./nlu-civil-input.js";

export type PendingCivilCreation = NonNullable<
  Awaited<ReturnType<typeof prepareCivilCreation>>
>;

/** The authenticated host owns the pending action. Only the view may leave
 * this module and the transport strips the operation, calendar and actor. */
export async function prepareCivilCreation(
  database: PrismaClient,
  token: unknown,
  ownerSelection: unknown,
  text: string,
  prediction: unknown,
  controls: unknown,
  clock: () => Date,
  referenceMs?: number,
) {
  const owner = z.uuid().safeParse(ownerSelection);
  if (!owner.success) return null;
  const ownerId = owner.data.toLowerCase();
  const fields = checkedCivilFields(
    text,
    prediction,
    controls,
    referenceMs === undefined ? clock() : new Date(referenceMs),
  );
  if (!fields) return null;
  Object.freeze(fields);
  const prepared = await database.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor || actor.userId !== ownerId) return null;
    const calendars = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM calendars WHERE owner_id = ${ownerId}::uuid FOR SHARE
    `;
    if (calendars.length !== 1 || !z.uuid().safeParse(calendars[0].id).success)
      return null;
    const calendarId = calendars[0].id;
    const session = await authenticateAccessToken(tx, token, clock);
    if (
      !session ||
      session.userId !== ownerId ||
      session.sessionId !== actor.sessionId
    )
      return null;
    const representation = createHash("sha256")
      .update(
        JSON.stringify({
          action: "CREATE_EVENT",
          ownerId,
          calendarId,
          fields,
        }),
      )
      .digest("hex");
    const proposal = prepareNluProposal(
      { actorId: ownerId, ownerId, sessionId: actor.sessionId },
      { version: "civil-create-v1", representation },
      clock(),
    );
    return proposal && { proposal, calendarId };
  });
  if (!prepared) return null;
  const { proposal, calendarId } = prepared;
  const scope = { actorId: ownerId, ownerId, sessionId: proposal.sessionId };
  let open = true,
    running = false;
  function discard() {
    open = false;
  }
  async function confirmButton(currentToken: unknown, input: unknown) {
    if (
      !open ||
      running ||
      !matchesNluConfirmation(proposal, scope, input, clock())
    ) {
      return { status: "invalid" } as const;
    }
    running = true;
    try {
      const result = await createOwnedCivilAppointment(
        database,
        currentToken,
        { ...fields, calendarId, requestKey: proposal.id },
        clock,
        (actor, id, now) =>
          open &&
          id === calendarId &&
          matchesNluConfirmation(
            proposal,
            { actorId: actor.userId, sessionId: actor.sessionId, ownerId },
            input,
            now,
          ),
      );
      if (result.status !== "unavailable") discard();
      return result;
    } finally {
      running = false;
    }
  }
  const view = Object.freeze({
    proposalId: proposal.id,
    operation: proposal.operation,
    expiresAt: proposal.expiresAt,
    ownerId,
    delegated: false,
    fields,
  });
  return Object.freeze({ view, discard, confirmButton });
}
