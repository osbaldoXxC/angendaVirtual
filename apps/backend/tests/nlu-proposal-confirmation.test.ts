import { describe, expect, it } from "vitest";
import {
  consumeConfirmedNluProposal,
  matchesNluConfirmation,
  prepareNluProposal,
  type NluProposal,
  type NluProposalTransactions,
  type NluProposalTransaction,
} from "../src/nlu-proposal-confirmation.js";

const scope = {
  actorId: "f38b33d2-ff1c-42d5-aa24-1724ddf42d81",
  sessionId: "434a08e8-1edb-4d1d-9b96-6577d56f43db",
  ownerId: "d05d242d-3865-4402-a87e-0ef75be6dd8a",
};
const operation = {
  representation: '{"action":"edit","target":"one","title":"test"}',
  version: "3",
};
const issued = new Date("2026-01-01T00:00:00Z");

describe("NLU proposal confirmation preparation", () => {
  it("binds one exact operation and expires at five minutes", () => {
    const proposal = prepareNluProposal(scope, operation, issued)!;
    const confirmation = {
      proposalId: proposal.id,
      confirmed: true,
      operation,
    };
    expect(
      matchesNluConfirmation(
        proposal,
        scope,
        confirmation,
        new Date(issued.getTime() + 299_999),
      ),
    ).toBe(true);
    expect(
      matchesNluConfirmation(
        proposal,
        scope,
        confirmation,
        new Date(issued.getTime() + 300_000),
      ),
    ).toBe(false);
    expect(
      matchesNluConfirmation(
        proposal,
        scope,
        confirmation,
        new Date(issued.getTime() - 1),
      ),
    ).toBe(false);
    expect(
      matchesNluConfirmation(proposal, scope, confirmation, new Date(NaN)),
    ).toBe(false);
  });

  it("rejects scope, proposal, confirmation, version and operation changes", () => {
    const proposal = prepareNluProposal(scope, operation, issued)!;
    const confirmation = {
      proposalId: proposal.id,
      confirmed: true,
      operation,
    };
    const otherId = "c65155fd-cdd2-4fb6-971b-0ae3c070f85d";
    for (const field of ["actorId", "sessionId", "ownerId"] as const) {
      expect(
        matchesNluConfirmation(
          proposal,
          { ...scope, [field]: otherId },
          confirmation,
          issued,
        ),
      ).toBe(false);
    }
    expect(
      matchesNluConfirmation(
        proposal,
        scope,
        { ...confirmation, proposalId: otherId },
        issued,
      ),
    ).toBe(false);
    expect(
      matchesNluConfirmation(
        proposal,
        scope,
        { ...confirmation, confirmed: false },
        issued,
      ),
    ).toBe(false);
    expect(
      matchesNluConfirmation(
        proposal,
        scope,
        { ...confirmation, operation: { ...operation, version: "4" } },
        issued,
      ),
    ).toBe(false);
    expect(
      matchesNluConfirmation(
        proposal,
        scope,
        {
          ...confirmation,
          operation: {
            ...operation,
            representation: operation.representation + " ",
          },
        },
        issued,
      ),
    ).toBe(false);
    expect(
      matchesNluConfirmation(
        proposal,
        scope,
        { ...confirmation, extra: true },
        issued,
      ),
    ).toBe(false);
  });

  it("copies and freezes the server snapshot and rejects invalid inputs", () => {
    const input = { ...operation };
    const proposal = prepareNluProposal(scope, input, issued)!;
    input.version = "4";
    expect(proposal.operation.version).toBe("3");
    expect(Object.isFrozen(proposal.operation)).toBe(true);
    expect(
      prepareNluProposal(scope, { ...operation, extra: true }, issued),
    ).toBeNull();
    expect(
      prepareNluProposal({ ...scope, sessionId: "bad" }, operation, issued),
    ).toBeNull();
    expect(prepareNluProposal(scope, operation, new Date(NaN))).toBeNull();
    expect(
      prepareNluProposal(scope, [operation, operation], issued),
    ).toBeNull();
  });
});

// A serialized fake exercises the transaction contract, including rollback;
// it is not evidence that any production storage adapter implements it.
class FakeTransactions implements NluProposalTransactions {
  private tail: Promise<void> = Promise.resolve();
  consumed = false;
  writes = 0;
  actor: unknown = scope;
  active = true;
  version = "3";
  failAfterWrite = false;
  rejectAfterWrite = false;
  constructor(readonly proposal: NluProposal) {}
  async transaction<T>(
    work: (tx: NluProposalTransaction) => Promise<T>,
  ): Promise<T> {
    const previous = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    const before = { consumed: this.consumed, writes: this.writes };
    try {
      return await work({
        lockProposal: async (id) =>
          id === this.proposal.id
            ? { proposal: this.proposal, consumed: this.consumed }
            : null,
        authenticate: async () => this.actor,
        revalidate: async (proposal) =>
          this.active && this.version === proposal.operation.version,
        markConsumed: async () => {
          this.consumed = true;
        },
        apply: async () => {
          this.writes++;
          if (this.failAfterWrite) throw new Error("failed");
          return this.rejectAfterWrite ? "rejected" : "applied";
        },
      });
    } catch (error) {
      this.consumed = before.consumed;
      this.writes = before.writes;
      throw error;
    } finally {
      release();
    }
  }
}

describe("atomic NLU proposal consumption contract", () => {
  function setup() {
    const proposal = prepareNluProposal(scope, operation, issued)!;
    const store = new FakeTransactions(proposal);
    const confirmation = {
      proposalId: proposal.id,
      confirmed: true,
      operation,
    };
    const consume = () =>
      consumeConfirmedNluProposal(store, confirmation, () => issued);
    return { store, consume };
  }

  it("serializes concurrent confirmations and rejects replay", async () => {
    const { store, consume } = setup();
    expect((await Promise.all([consume(), consume()])).sort()).toEqual([
      "applied",
      "rejected",
    ]);
    expect(await consume()).toBe("rejected");
    expect(store.writes).toBe(1);
  });

  it("rejects revoked session or delegation and obsolete version before consumption", async () => {
    const { store, consume } = setup();
    store.actor = null;
    expect(await consume()).toBe("rejected");
    store.actor = scope;
    store.active = false;
    expect(await consume()).toBe("rejected");
    store.active = true;
    store.version = "4";
    expect(await consume()).toBe("rejected");
    expect(store.consumed).toBe(false);
    expect(store.writes).toBe(0);
  });

  it("rolls back consumption and domain changes on rejection and failure", async () => {
    const { store, consume } = setup();
    store.rejectAfterWrite = true;
    expect(await consume()).toBe("rejected");
    expect([store.consumed, store.writes]).toEqual([false, 0]);
    store.rejectAfterWrite = false;
    store.failAfterWrite = true;
    await expect(consume()).rejects.toThrow("failed");
    expect([store.consumed, store.writes]).toEqual([false, 0]);
    store.failAfterWrite = false;
    expect(await consume()).toBe("applied");
  });
});
