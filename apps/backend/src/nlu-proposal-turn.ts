import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  prepareTimedCreation,
  type PendingTimedCreation,
} from "./nlu-timed-creation.js";
import {
  prepareCivilCreation,
  type PendingCivilCreation,
} from "./nlu-civil-creation.js";
import {
  prepareQuotedCancellation,
  type PendingOwnedCancellation,
} from "./timed-appointment-mutation.js";
import {
  prepareQuotedCompletion,
  type PendingOwnedCompletion,
} from "./appointment-completion.js";

type Pending =
  | PendingTimedCreation
  | PendingCivilCreation
  | PendingOwnedCancellation
  | PendingOwnedCompletion;
type Slot = { pending: Pending; timeout: NodeJS.Timeout; busy: boolean };
const button = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("confirm"), proposalId: z.uuid() }),
  z.strictObject({ action: z.literal("discard"), proposalId: z.uuid() }),
  z.strictObject({
    action: z.literal("confirm-overlap"),
    proposalId: z.uuid(),
    confirmationToken: z.string().regex(/^[0-9a-f]{64}$/),
  }),
]);

/**
 * One authenticated server turn, never serialized. The trusted host owns the
 * instance and closes it on edits, scope loss, disconnect or session change.
 * No token, raw instruction or model result is retained by this registry.
 * Losing the process loses the proposals. Nothing restores them from a view.
 */
export class NluProposalTurn {
  readonly #slots = new Map<string, Slot>();
  #closed = false;

  constructor(
    private readonly database: PrismaClient,
    private readonly clock: () => Date,
  ) {}

  async creation(
    token: unknown,
    ownerSelection: unknown,
    text: string,
    candidate: unknown,
    controls: unknown,
    referenceMs?: number,
  ) {
    if (this.#closed) return null;
    const pending =
      (await prepareTimedCreation(
        this.database,
        token,
        ownerSelection,
        text,
        candidate,
        controls,
        this.clock,
        referenceMs,
      )) ??
      (await prepareCivilCreation(
        this.database,
        token,
        ownerSelection,
        text,
        candidate,
        controls,
        this.clock,
        referenceMs,
      ));
    return this.#keep(pending);
  }

  async cancellation(token: unknown, text: string, candidate: unknown) {
    if (this.#closed) return null;
    const pending = await prepareQuotedCancellation(
      this.database,
      token,
      text,
      candidate,
      this.clock,
    );
    return this.#keep(pending);
  }

  async completion(token: unknown, text: string, candidate: unknown) {
    if (this.#closed) return null;
    return this.#keep(
      await prepareQuotedCompletion(
        this.database,
        token,
        text,
        candidate,
        this.clock,
      ),
    );
  }

  #keep<T extends Pending>(pending: T | null): T["view"] | null {
    if (!pending) return null;
    const { proposalId, expiresAt } = pending.view;
    const remaining = expiresAt - this.clock().getTime();
    if (
      this.#closed ||
      this.#slots.has(proposalId) ||
      !Number.isSafeInteger(remaining) ||
      remaining <= 0 ||
      remaining > 300000
    ) {
      pending.discard();
      return null;
    }
    const timeout = setTimeout(() => this.#remove(proposalId), remaining);
    timeout.unref();
    this.#slots.set(proposalId, { pending, timeout, busy: false });
    return pending.view;
  }

  #remove(id: string) {
    const slot = this.#slots.get(id);
    if (!slot) return;
    clearTimeout(slot.timeout);
    slot.pending.discard();
    this.#slots.delete(id);
  }

  /** Only the trusted button transport calls this method. Free text, model
   * predictions, replacement fields and arbitrary confirmation flags fail. */
  async click(token: unknown, event: unknown) {
    const parsed = button.safeParse(event);
    if (!parsed.success || this.#closed) return { status: "invalid" } as const;
    const { proposalId, action } = parsed.data;
    const slot = this.#slots.get(proposalId);
    if (!slot || slot.busy) return { status: "invalid" } as const;
    const { pending } = slot;
    const remaining = pending.view.expiresAt - this.clock().getTime();
    if (
      !Number.isSafeInteger(remaining) ||
      remaining <= 0 ||
      remaining > 300000
    ) {
      this.#remove(proposalId);
      return { status: "invalid" } as const;
    }
    if (action === "discard") {
      this.#remove(proposalId);
      return { status: "discarded" } as const;
    }
    const answer = {
      proposalId,
      confirmed: true,
      operation: pending.view.operation,
    };
    slot.busy = true;
    try {
      const result =
        action === "confirm"
          ? await pending.confirmButton(token, answer)
          : "confirmOverlapButton" in pending
            ? await pending.confirmOverlapButton(token, {
                ...answer,
                confirmOverlap: true,
                confirmationToken: parsed.data.confirmationToken,
              })
            : { status: "invalid" as const };
      if (
        result.status !== "overlap" &&
        result.status !== "unavailable" &&
        result.status !== "invalid"
      ) {
        this.#remove(proposalId);
      }
      if (this.#closed) return { status: "unavailable" } as const;
      return result;
    } finally {
      slot.busy = false;
    }
  }

  close() {
    this.#closed = true;
    for (const id of this.#slots.keys()) this.#remove(id);
  }
}
