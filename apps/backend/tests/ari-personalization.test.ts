import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  classifyAriCorrection,
  createAriPersonalization,
} from "../src/ari-personalization.js";

const query = { hour: 10, explicitPeriod: false, clarificationPending: false };
let token = randomUUID();
const signal = () => ({
  consentToken: token,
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

describe("Ari contextual personalization", () => {
  it("requires consent, three different sessions, and isolates accounts", () => {
    const service = createAriPersonalization();
    const a = randomUUID(),
      b = randomUUID();
    expect(service.recordConfirmed(a, signal())).toBe(false);
    service.setConsent(a, true);
    token = service.captureConsent(a)!;
    const first = signal();
    expect(service.recordConfirmed(a, first)).toBe(true);
    expect(service.recordConfirmed(a, first)).toBe(false);
    expect(
      service.recordConfirmed(a, { ...signal(), sessionId: first.sessionId }),
    ).toBe(true);
    expect(service.suggest(a, query)).toBeUndefined();
    service.recordConfirmed(a, signal());
    service.recordConfirmed(a, signal());
    expect(service.suggest(a, query)).toBe("am");
    expect(service.suggest(b, query)).toBeUndefined();
    expect(
      service.suggest(a, { ...query, explicitPeriod: true }),
    ).toBeUndefined();
    expect(
      service.suggest(a, { ...query, clarificationPending: true }),
    ).toBeUndefined();
  });

  it("rejects cancelled, changed, ambiguous, mismatched and unstructured signals", () => {
    const service = createAriPersonalization();
    const a = randomUUID();
    service.setConsent(a, true);
    token = service.captureConsent(a)!;
    for (const change of [
      { outcome: "cancelled" },
      { outcome: "failed" },
      { outcome: "ambiguous" },
      { correctionKind: "change" },
      { correctionKind: "uncertain" },
      { savedRevision: 3 },
      { savedPeriod: "pm" },
      { transcript: "private" },
    ])
      expect(service.recordConfirmed(a, { ...signal(), ...change })).toBe(
        false,
      );
    expect(service.suggest(a, query)).toBeUndefined();
  });

  it("retracts on contradiction and deletion, and pauses new signals", () => {
    const service = createAriPersonalization();
    const a = randomUUID();
    service.setConsent(a, true);
    token = service.captureConsent(a)!;
    for (let i = 0; i < 3; i++) service.recordConfirmed(a, signal());
    expect(service.suggest(a, query)).toBe("am");
    service.pause(a);
    expect(service.suggest(a, query)).toBeUndefined();
    service.setConsent(a, true);
    token = service.captureConsent(a)!;
    expect(service.suggest(a, query)).toBe("am");
    service.recordConfirmed(a, {
      ...signal(),
      previous: "am",
      corrected: "pm",
      savedPeriod: "pm",
    });
    expect(service.suggest(a, query)).toBeUndefined();
    service.pause(a);
    expect(service.suggest(a, query)).toBeUndefined();
    expect(service.recordConfirmed(a, signal())).toBe(false);
    service.deleteLearning(a);
    service.setConsent(a, true);
    token = service.captureConsent(a)!;
    expect(service.suggest(a, query)).toBeUndefined();
  });
});

it("classifies only short unambiguous correction language", () => {
  expect(classifyAriCorrection("Dije por la mañana.")).toBe("interpretation");
  expect(classifyAriCorrection("Mejor cámbiala a la tarde")).toBe("change");
  expect(
    classifyAriCorrection("Dije por la mañana, pero mejor a la tarde"),
  ).toBe("uncertain");
});

it("checkpoints only completed batches and invalidates in-flight work on deletion", async () => {
  const service = createAriPersonalization();
  const a = randomUUID();
  service.setConsent(a, true);
  token = service.captureConsent(a)!;
  service.recordConfirmed(a, signal());
  const execute = vi.fn(
    async (_batch: unknown, _signal: AbortSignal, _metadata: unknown) => {},
  );
  expect((await service.runBatch(execute, { minimum: 2 })).status).toBe(
    "insufficient",
  );
  service.recordConfirmed(a, signal());
  expect((await service.runBatch(execute, { minimum: 2 })).status).toBe(
    "completed",
  );
  expect(execute.mock.calls.length).toBe(1);
  expect((await service.runBatch(execute, { minimum: 2 })).status).toBe(
    "unchanged",
  );
  service.recordConfirmed(a, signal());
  let abortSignal: AbortSignal | undefined;
  let finish!: () => void;
  const pending = service.runBatch(
    async (_batch, signal) => {
      abortSignal = signal;
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
    },
    { minimum: 1 },
  );
  service.deleteLearning(a);
  expect(abortSignal?.aborted).toBe(true);
  finish();
  expect((await pending).status).toBe("invalidated");
  expect(
    (await service.runBatch(execute, { minimum: 1, force: true })).status,
  ).toBe("completed");
  expect(execute.mock.calls.at(-1)?.[0]).toEqual([]);
  expect(execute.mock.calls.at(-1)?.[2]).toMatchObject({
    rebuildRequired: true,
  });
});

it("does not accept a consent token from before pause and resumption", () => {
  const service = createAriPersonalization();
  const a = randomUUID();
  service.setConsent(a, true);
  token = service.captureConsent(a)!;
  const stale = signal();
  service.pause(a);
  service.setConsent(a, true);
  expect(service.recordConfirmed(a, stale)).toBe(false);
});
