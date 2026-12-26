import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
import { createAriPersonalizationStore } from "../src/ari-personalization-store.js";
import { withSyntheticCustody } from "./collaboration-custody-fixture.js";

it.skipIf(process.env.AGENDA_TEST_PREPARED !== "1")(
  "isolates durable consent, deduplicates saved signals and fences revocation",
  async () => {
    await withSyntheticCustody(async (db) => {
      const a = randomUUID(),
        b = randomUUID();
      const clock = () => new Date();
      try {
        const [first, second] = await db.$transaction(async (tx) => {
          await tx.user.createMany({ data: [{ id: a }, { id: b }] });
          return [
            await issueAuthenticatedSession(tx, a, null, clock()),
            await issueAuthenticatedSession(tx, b, null, clock()),
          ];
        });
        if (first.status !== "issued" || second.status !== "issued")
          throw new Error("Synthetic sessions required");
        const store = createAriPersonalizationStore(db, clock);
        const enabled = await store.enable(first.accessToken);
        if (enabled.status !== "ok") throw new Error("Expected consent");
        const signal = () => ({
          consentToken: enabled.generation,
          deduplicationId: randomUUID(),
          sessionId: randomUUID(),
          context: { hour: 10 },
          previous: "pm",
          corrected: "am",
          correctionKind: "interpretation",
          correctedRevision: 2,
          savedRevision: 2,
          savedPeriod: "am",
          outcome: "saved",
        });
        // Synthetic verifier tests the store boundary, not appointment persistence.
        const verifySaved = async () => true;
        const one = signal();
        expect(
          (await store.recordConfirmed(first.accessToken, one, verifySaved))
            .status,
        ).toBe("recorded");
        expect(
          (await store.recordConfirmed(first.accessToken, one, verifySaved))
            .status,
        ).toBe("duplicate");
        expect(
          (
            await store.recordConfirmed(
              second.accessToken,
              signal(),
              verifySaved,
            )
          ).status,
        ).toBe("disabled");
        expect(
          (
            await store.recordConfirmed(
              first.accessToken,
              { ...signal(), outcome: "cancelled" },
              verifySaved,
            )
          ).status,
        ).toBe("invalid");
        expect(
          (
            await store.recordConfirmed(
              first.accessToken,
              signal(),
              async () => false,
            )
          ).status,
        ).toBe("unverified");
        await store.recordConfirmed(first.accessToken, signal(), verifySaved);
        await store.recordConfirmed(first.accessToken, signal(), verifySaved);
        const query = {
          hour: 10,
          explicitPeriod: false,
          clarificationPending: false,
        };
        expect(await store.suggest(first.accessToken, query)).toMatchObject({
          status: "ok",
          period: "am",
        });
        expect(await store.suggest(second.accessToken, query)).toMatchObject({
          status: "ok",
          period: null,
        });
        await store.pause(first.accessToken);
        expect(await store.suggest(first.accessToken, query)).toMatchObject({
          status: "ok",
          period: null,
        });
        await store.enable(first.accessToken);
        expect(
          (
            await store.recordConfirmed(
              first.accessToken,
              signal(),
              verifySaved,
            )
          ).status,
        ).toBe("disabled");
        const erased = await store.erase(first.accessToken);
        expect(erased).toMatchObject({
          status: "ok",
          enabled: false,
          rebuildRequired: true,
        });
        const [remaining] = await db.$queryRaw<
          Array<{ count: number }>
        >`SELECT COUNT(*)::int AS count FROM ari_learning_signals WHERE account_id = ${a}::uuid`;
        expect(remaining.count).toBe(0);
      } finally {
        const userId = { in: [a, b] };
        await db.$transaction([
          db.refreshToken.deleteMany({ where: { session: { userId } } }),
          db.authSession.deleteMany({ where: { userId } }),
          db.user.deleteMany({ where: { id: userId } }),
        ]);
      }
    });
  },
);
