import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import {
  prepareNluProposal,
  matchesNluConfirmation,
  type NluProposal,
} from "./nlu-proposal-confirmation.js";
import { checkedCreationFields } from "./nlu-creation-input.js";
import { createDelegatedAppointment } from "./delegated-appointment-create.js";
import {
  createOwnedTimedAppointment,
  type CreationBinding,
  type CreateTimedResult,
} from "./timed-appointment-service.js";

type Fields = NonNullable<ReturnType<typeof checkedCreationFields>>;
const answer = z.strictObject({
  proposalId: z.uuid(),
  confirmed: z.literal(true),
  operation: z.strictObject({
    version: z.string(),
    representation: z.string(),
  }),
});
const overlapAnswer = answer.extend({
  confirmOverlap: z.literal(true),
  confirmationToken: z.string().regex(/^[0-9a-f]{64}$/),
});

export interface PendingTimedCreation {
  readonly view: Readonly<{
    proposalId: string;
    operation: NluProposal["operation"];
    expiresAt: number;
    ownerId: string;
    delegated: boolean;
    fields: Readonly<Fields>;
  }>;
  discard(): void;
  confirmButton(token: unknown, input: unknown): Promise<CreateTimedResult>;
  confirmOverlapButton(
    token: unknown,
    input: unknown,
  ): Promise<CreateTimedResult>;
}

/**
 * Internal authenticated host only. Pass the original turn independently from
 * the NLU candidate. Target owner and explicit controls come from the host.
 * The host drops the handle and view when the turn or session changes.
 */
export async function prepareTimedCreation(
  database: PrismaClient,
  token: unknown,
  ownerSelection: unknown,
  text: string,
  prediction: unknown,
  controls: unknown,
  clock: () => Date,
  referenceMs?: number,
): Promise<PendingTimedCreation | null> {
  const target = z.uuid().safeParse(ownerSelection);
  if (!target.success) return null;
  const ownerId = target.data.toLowerCase();
  const fields = checkedCreationFields(
    text,
    prediction,
    controls,
    referenceMs === undefined ? clock : () => new Date(referenceMs),
  );
  if (!fields) return null;
  Object.freeze(fields);
  const prepared = await database.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return null;
    const delegated = ownerId !== actor.userId;
    if (delegated && fields.visibility !== "SHARED") return null;
    const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM calendars WHERE owner_id = ${ownerId}::uuid FOR SHARE
    `;
    if (!calendar) return null;
    let revision: number | null = null;
    if (delegated) {
      const [link] = await tx.$queryRaw<
        Array<{ status: string; revision: number }>
      >`
        SELECT status::text AS status, revision FROM owner_assistant_links
        WHERE owner_id = ${ownerId}::uuid AND assistant_id = ${actor.userId}::uuid FOR SHARE
      `;
      if (
        !link ||
        link.status !== "ACTIVE" ||
        !Number.isSafeInteger(link.revision)
      )
        return null;
      revision = link.revision;
    }
    const fresh = await authenticateAccessToken(tx, token, clock);
    if (
      !fresh ||
      actor.userId !== fresh.userId ||
      actor.sessionId !== fresh.sessionId
    )
      return null;
    const now = clock();
    if (Date.parse(fields.startsAt) <= now.getTime()) return null;
    const representation = createHash("sha256")
      .update(
        JSON.stringify({
          action: "CREATE_EVENT",
          ownerId,
          calendarId: calendar.id,
          revision,
          fields,
        }),
      )
      .digest("hex");
    const proposal = prepareNluProposal(
      { actorId: actor.userId, sessionId: actor.sessionId, ownerId },
      { representation, version: "timed-create-v1" },
      now,
    );
    return proposal && { proposal, calendarId: calendar.id, revision };
  });
  return (
    prepared &&
    pending(
      database,
      clock,
      fields,
      prepared.proposal,
      prepared.calendarId,
      prepared.revision,
    )
  );
}

function pending(
  database: PrismaClient,
  clock: () => Date,
  fields: Fields,
  proposal: NluProposal,
  calendarId: string,
  revision: number | null,
): PendingTimedCreation {
  const { ownerId } = proposal;
  const delegated = revision !== null;
  let open = true,
    running = false;
  let overlap: string | undefined;
  function discard() {
    open = false;
    overlap = undefined;
  }
  async function submit(
    token: unknown,
    input: unknown,
    second: boolean,
  ): Promise<CreateTimedResult> {
    const parsed = second
      ? overlapAnswer.safeParse(input)
      : answer.safeParse(input);
    if (
      !parsed.success ||
      !open ||
      running ||
      second !== Boolean(overlap) ||
      (second &&
        (!("confirmationToken" in parsed.data) ||
          parsed.data.confirmationToken !== overlap))
    ) {
      return { status: "invalid" };
    }
    const { proposalId, confirmed, operation } = parsed.data;
    const evidence = { proposalId, confirmed, operation };
    const binding: CreationBinding = (actor, calendar, link, now) =>
      open &&
      calendarId === calendar &&
      revision === link &&
      Date.parse(fields.startsAt) > now.getTime() &&
      matchesNluConfirmation(
        proposal,
        { actorId: actor.userId, sessionId: actor.sessionId, ownerId },
        evidence,
        now,
      );
    if (
      proposalId !== proposal.id ||
      operation.version !== proposal.operation.version ||
      operation.representation !== proposal.operation.representation ||
      clock().getTime() >= proposal.expiresAt
    ) {
      return { status: "invalid" };
    }
    running = true;
    try {
      const { visibility, ...shared } = fields;
      const body = {
        ...shared,
        requestKey: proposal.id,
        overlapConfirmation: overlap,
      };
      const result = delegated
        ? await createDelegatedAppointment(
            database,
            token,
            ownerId,
            body,
            clock,
            binding,
          )
        : await createOwnedTimedAppointment(
            database,
            token,
            { ...body, visibility, calendarId },
            clock,
            undefined,
            binding,
          );
      if (result.status === "overlap" && open)
        overlap = result.confirmationToken;
      else if (result.status !== "unavailable") discard();
      return result;
    } finally {
      running = false;
    }
  }
  return Object.freeze({
    view: Object.freeze({
      proposalId: proposal.id,
      operation: proposal.operation,
      expiresAt: proposal.expiresAt,
      ownerId,
      delegated,
      fields,
    }),
    discard,
    confirmButton: (token: unknown, input: unknown) =>
      submit(token, input, false),
    confirmOverlapButton: (token: unknown, input: unknown) =>
      submit(token, input, true),
  });
}
