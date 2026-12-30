import { expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import {
  MlLocalDispatch,
  type LocalLeaseCoordinator,
} from "../src/ml-local-dispatch.js";
import { generateOpaqueToken } from "../src/opaque-token.js";
import { createLocalVoiceAdapter } from "../src/voice-local-adapter.js";
import { VoiceReviewSession } from "../src/voice-review-session.js";

const privacy = {
  microphone: true,
  notices: false,
  name: false,
  case: false,
  address: false,
  time: false,
  reason: false,
  rate: 1,
};

it("disposes transcript state when STT output loses delivery at lease finish", async () => {
  const scope = {
    actorId: randomUUID(),
    sessionId: randomUUID(),
    ownerId: "",
    linkRevision: null,
  };
  scope.ownerId = scope.actorId;
  const tx = {
    async $queryRaw(strings: TemplateStringsArray) {
      const sql = strings.join("?");
      if (sql.includes("FROM auth_sessions")) return [{ id: scope.sessionId }];
      if (sql.includes("UPDATE auth_sessions"))
        return [{ id: scope.sessionId, user_id: scope.actorId }];
      throw Error("Unexpected query");
    },
  };
  const deadline = new Date(Date.now() + 59_000);
  const db = {
    $transaction: (fn: (arg: typeof tx) => unknown) => fn(tx),
    $queryRaw: async () => [{ execution_until_ms: BigInt(deadline.getTime()) }],
  } as unknown as PrismaClient;
  const acquire: LocalLeaseCoordinator["acquire"] = async (
    _kind,
    selected,
    signal,
  ) => ({
    ...selected,
    jobId: randomUUID(),
    generation: 1n,
    executionToken: generateOpaqueToken(),
    signal,
  });
  const finish = vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false);
  const clock = () => new Date();
  const dispatcher = new MlLocalDispatch(db, { acquire, finish }, clock);
  const token = generateOpaqueToken();
  const worker = vi.fn(async () => ({
    status: "review_required",
    text: "Cita ficticia revisable",
  }));
  const signal = new AbortController().signal;
  const createVoice = () => {
    const session = new VoiceReviewSession(db, scope, clock);
    const transcribe = vi.spyOn(session, "transcribe");
    const adapter = createLocalVoiceAdapter(
      session,
      token,
      dispatcher.voiceLease(scope, token),
      worker,
      async () => ({ status: "unavailable" }),
    );
    return { session, transcribe, adapter };
  };
  const previous = createVoice();
  const current = createVoice();
  const open = () => Readable.from([Buffer.from([1])]);
  try {
    const previousPrivacy = await previous.adapter.configure(privacy, signal);
    const currentPrivacy = await current.adapter.configure(privacy, signal);
    if (
      previousPrivacy.status !== "configured" ||
      currentPrivacy.status !== "configured"
    )
      throw Error("Privacy not configured");
    const delivered = await previous.adapter.transcribe(
      open,
      signal,
      previousPrivacy.revision,
    );
    if (delivered.status !== "review_required")
      throw Error("First transcript not delivered");

    const result = await current.adapter.transcribe(
      open,
      signal,
      currentPrivacy.revision,
    );
    expect(result).toEqual({ status: "unavailable" });
    expect(finish).toHaveBeenCalledTimes(2);
    const discarded = await current.transcribe.mock.results[0]?.value;
    if (discarded?.status !== "review_required")
      throw Error("Second transcript not produced");
    expect(discarded.text).toBe("Cita ficticia revisable");
    expect(current.session.edit(discarded.revision, "Cita editada")).toEqual({
      status: "stale",
    });
    expect(
      previous.session.edit(delivered.revision, "Otra cita"),
    ).toMatchObject({
      status: "review_required",
      text: "Otra cita",
    });
  } finally {
    current.adapter.close();
    previous.adapter.close();
  }
});
