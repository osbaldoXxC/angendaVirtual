import { VoiceReviewSession } from "../src/voice-review-session.js";
import {
  createLocalVoiceAdapter,
  type VoiceLease,
} from "../src/voice-local-adapter.js";
import { bindRunningText } from "../src/nlu-running-job.js";
import { digestOpaqueToken, generateOpaqueToken } from "../src/opaque-token.js";
import {
  prepareAdmittedText,
  type AdmittedTextJob,
} from "../src/nlu-text-turn.js";
import type { TextInference } from "../src/nlu-python-worker.js";
import type { PrismaClient } from "@prisma/client";
import { Readable } from "node:stream";
import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
const options = { timeZone: "America/Guatemala", visibility: "PRIVATE" };
const silent = {
  microphone: true,
  notices: false,
  name: false,
  case: false,
  address: false,
  time: false,
  reason: false,
  rate: 1,
};
function fixture(now = "2028-01-01T00:00:00Z") {
  const token = generateOpaqueToken(),
    actorId = randomUUID(),
    sessionId = randomUUID(),
    calendar = randomUUID();
  const controller = new AbortController();
  const clock = () => new Date(now);
  const job: AdmittedTextJob = {
    actorId,
    sessionId,
    ownerId: actorId,
    linkRevision: null,
    deadline: Date.now() + 60000,
    signal: controller.signal,
    isCurrent: async () => true,
  };
  const state = {
    sessionId: job.sessionId,
    revision: 1,
    active: true,
    writes: 0,
  };
  const tx = {
    calendar: { findUnique: async () => ({ id: calendar }) },
    async $queryRaw(strings: TemplateStringsArray) {
      const sql = strings.join("?");
      if (sql.includes("FROM auth_sessions")) return [{ id: state.sessionId }];
      if (sql.includes("UPDATE auth_sessions"))
        return [{ id: state.sessionId, user_id: actorId }];
      if (sql.includes("FROM calendars")) return [{ id: calendar }];
      if (sql.includes("FROM owner_assistant_links"))
        return [
          {
            revision: state.revision,
            status: state.active ? "ACTIVE" : "REVOKED",
          },
        ];
      if (sql.includes("FROM civil_appointments")) return [];
      if (
        sql.includes("FROM appointment_assignments") &&
        sql.includes("UNION ALL")
      )
        return [];
      if (sql.includes("GREATEST(starts_at"))
        return [
          {
            starts_at: new Date("2028-04-01T16:00:00Z"),
            ends_at: new Date("2028-04-01T17:00:00Z"),
            title: "Privada",
            id: randomUUID(),
          },
        ];
      if (sql.includes("FROM timed_appointments"))
        return [
          {
            id: randomUUID(),
            title: "📅 Revisión",
            version: 3,
            completion_revision: 0,
            starts_at: new Date("2028-04-01T16:00:00Z"),
            time_zone: "America/Guatemala",
          },
        ];
      if (sql.includes("FROM rpo_write_authority"))
        return [{ singleton: true }];
      throw Error("Unexpected query");
    },
    async $executeRaw() {
      state.writes++;
      return 1;
    },
  };
  const db = {
    $transaction: (fn: (txArg: typeof tx) => unknown) => fn(tx),
  } as unknown as PrismaClient;
  const prepare = (text: string, infer: TextInference, scope = job) =>
    prepareAdmittedText(
      db,
      token,
      scope,
      text,
      [options, options],
      infer,
      clock,
    );
  const ticket = {
    ...job,
    jobId: randomUUID(),
    generation: 3n,
    executionToken: generateOpaqueToken(),
  };
  const active = { running: true, deadline: job.deadline, kind: "NLU" };
  db.$queryRaw = vi.fn(
    async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join("?");
      for (const guard of [
        "j.id=c.active_job_id",
        "j.generation=c.generation",
        "j.status='RUNNING'",
        "j.kind=?",
        "s.revoked_at IS NULL",
        "j.execution_until>clock_timestamp()",
      ])
        expect(sql).toContain(guard);
      const expected = [
        ticket.jobId,
        3n,
        active.kind,
        digestOpaqueToken(ticket.executionToken),
        actorId,
        sessionId,
        actorId,
      ];
      return active.running && expected.every((v, i) => values[i] === v)
        ? [{ execution_until_ms: BigInt(active.deadline) }]
        : [];
    },
  ) as unknown as PrismaClient["$queryRaw"];
  const bind = (text: string, infer: TextInference, dispatch = ticket) =>
    bindRunningText(db, dispatch, token, text, [options], infer, clock);
  return {
    prepare,
    state,
    job,
    controller,
    token,
    bind,
    ticket,
    active,
    db,
    clock,
  };
}

it("connects consent, STT and edited review using separate leases", async () => {
  const { db, clock, ticket, token, active, state } = fixture();
  const session = new VoiceReviewSession(db, ticket, clock);
  const leases: string[] = [];
  const lease: VoiceLease = async (kind, signal, execute) => {
    leases.push(kind);
    active.kind = kind;
    return signal.aborted ? { status: "unavailable" } : execute(ticket);
  };
  const infer = vi.fn(async (text: string) => ({
    status: "clarification_required",
    questions: [text ? "Which appointment?" : "Empty"],
  }));
  const worker = vi.fn(async () => ({
    status: "review_required",
    text: "Cancela otra cita",
  }));
  const adapter = createLocalVoiceAdapter(session, token, lease, worker, infer);
  const signal = new AbortController().signal;
  const open = vi.fn(() => Readable.from([Buffer.from([1, 2])]));
  expect(await adapter.transcribe(open, signal, 1)).toEqual({
    status: "unavailable",
  });
  expect(open).not.toHaveBeenCalled();
  const configured = await adapter.configure(silent, signal);
  if (configured.status !== "configured") throw Error("Privacy not configured");
  const transcript = await adapter.transcribe(
    open,
    signal,
    configured.revision,
  );
  if (transcript.status !== "review_required") throw Error("No transcript");
  expect(open.mock.results[0].value.destroyed).toBe(true);
  const result = await adapter.prepare(
    {
      revision: transcript.revision,
      text: "Cancela una cita",
      controls: [options],
    },
    signal,
  );
  expect(result.status).toBe("clarification_required");
  expect(infer.mock.calls[0][0]).toBe("Cancela una cita");
  expect(leases).toEqual(["STT", "STT", "NLU"]);
  expect(state.writes).toBe(0);
  adapter.close();
  expect(
    await adapter.prepare(
      {
        revision: transcript.revision,
        text: "Cancela una cita",
        controls: [options],
      },
      signal,
    ),
  ).toEqual({ status: "unavailable" });
});

it("fails closed for an aborted signal and a rejected lease", async () => {
  const { db, clock, ticket, token } = fixture();
  const lease: VoiceLease = async () => {
    throw Error("lease failed");
  };
  const adapter = createLocalVoiceAdapter(
    new VoiceReviewSession(db, ticket, clock),
    token,
    lease,
    async () => ({ status: "unavailable" }),
    async () => ({ status: "unavailable" }),
  );
  const cancelled = new AbortController();
  cancelled.abort();
  expect(await adapter.configure(silent, cancelled.signal)).toEqual({
    status: "unavailable",
  });
  const signal = new AbortController().signal;
  const configured = await adapter.configure(silent, signal);
  if (configured.status !== "configured") throw Error("Privacy not configured");
  const open = vi.fn(() => Readable.from([Buffer.from([1])]));
  expect(await adapter.transcribe(open, signal, configured.revision)).toEqual({
    status: "unavailable",
  });
  expect(open).not.toHaveBeenCalled();
  adapter.close();
});

it("cancels active transcription on caller abort and ignores late output", async () => {
  const { db, clock, ticket, token, active } = fixture();
  const lease: VoiceLease = async (kind, _signal, execute) => {
    active.kind = kind;
    return execute(ticket);
  };
  let started!: () => void, finish!: (result: unknown) => void;
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });
  const pending = new Promise<unknown>((resolve) => {
    finish = resolve;
  });
  const adapter = createLocalVoiceAdapter(
    new VoiceReviewSession(db, ticket, clock),
    token,
    lease,
    async () => {
      started();
      return pending;
    },
    async () => ({ status: "unavailable" }),
  );
  const controller = new AbortController();
  const configured = await adapter.configure(silent, controller.signal);
  if (configured.status !== "configured") throw Error("Privacy not configured");
  const media = Readable.from([Buffer.from([1])]);
  const result = adapter.transcribe(
    () => media,
    controller.signal,
    configured.revision,
  );
  await ready;
  controller.abort();
  finish({ status: "review_required", text: "Cita ficticia" });
  expect(await result).toEqual({ status: "unavailable" });
  expect(media.destroyed).toBe(true);
  expect(await adapter.click({}, new AbortController().signal)).toEqual({
    status: "unavailable",
  });
  adapter.close();
});

it("aborts active transcription on close and ignores a late worker result", async () => {
  const { db, clock, ticket, token, active } = fixture();
  const session = new VoiceReviewSession(db, ticket, clock);
  const lease: VoiceLease = async (kind, _signal, execute) => {
    active.kind = kind;
    return execute(ticket);
  };
  let started!: () => void, finish!: (result: unknown) => void;
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });
  const pending = new Promise<unknown>((resolve) => {
    finish = resolve;
  });
  const worker = vi.fn(async () => {
    started();
    return pending;
  });
  const adapter = createLocalVoiceAdapter(
    session,
    token,
    lease,
    worker,
    async () => ({ status: "unavailable" }),
  );
  const signal = new AbortController().signal;
  const configured = await adapter.configure(silent, signal);
  if (configured.status !== "configured") throw Error("Privacy not configured");
  const media = Readable.from([Buffer.from([1])]);
  const result = adapter.transcribe(() => media, signal, configured.revision);
  await ready;
  adapter.close();
  finish({ status: "review_required", text: "Cancela una cita" });
  expect(await result).toEqual({ status: "unavailable" });
  expect(media.destroyed).toBe(true);
});
