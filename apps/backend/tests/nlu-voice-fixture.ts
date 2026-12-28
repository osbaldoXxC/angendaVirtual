import { expect } from "vitest";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { MlLocalDispatch } from "../src/ml-local-dispatch.js";
import type { VoiceLease } from "../src/voice-local-adapter.js";
import { digestOpaqueToken, generateOpaqueToken } from "../src/opaque-token.js";

export function voiceFixture() {
  const token = generateOpaqueToken(),
    actorId = randomUUID(),
    sessionId = randomUUID(),
    calendar = randomUUID();
  const controller = new AbortController(),
    clock = () => new Date("2028-04-01T04:30:00Z");
  const ticket = {
    actorId,
    sessionId,
    ownerId: actorId,
    linkRevision: null,
    deadline: Date.now() + 60_000,
    signal: controller.signal,
    isCurrent: async () => true,
    jobId: randomUUID(),
    generation: 3n,
    executionToken: generateOpaqueToken(),
  };
  const state = {
    kind: "STT" as "STT" | "NLU",
    writes: 0,
    failFinish: new Set<string>(),
  };
  const tx = {
    calendar: { findUnique: async () => ({ id: calendar }) },
    async $queryRaw(strings: TemplateStringsArray) {
      const sql = strings.join("?");
      if (sql.includes("FROM auth_sessions")) return [{ id: sessionId }];
      if (sql.includes("UPDATE auth_sessions"))
        return [{ id: sessionId, user_id: actorId }];
      if (sql.includes("FROM calendars")) return [{ id: calendar }];
      if (sql.includes("FROM civil_appointments")) return [];
      if (
        sql.includes("FROM appointment_assignments") &&
        sql.includes("UNION ALL")
      )
        return [];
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
      throw Error("Unexpected fixture query");
    },
    async $executeRaw() {
      state.writes++;
      return 1;
    },
  };
  const db = {
    $transaction: (fn: (arg: typeof tx) => unknown) => fn(tx),
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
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
        state.kind,
        digestOpaqueToken(ticket.executionToken),
        actorId,
        sessionId,
        actorId,
      ];
      return expected.every((v, i) => values[i] === v)
        ? [{ execution_until_ms: BigInt(ticket.deadline) }]
        : [];
    },
  } as unknown as PrismaClient;
  const dispatcher = new MlLocalDispatch(
    db,
    {
      acquire: async (kind, scope, signal) => {
        state.kind = kind;
        return {
          ...scope,
          jobId: ticket.jobId,
          generation: ticket.generation,
          executionToken: ticket.executionToken,
          signal,
        };
      },
      finish: async () => !state.failFinish.has(state.kind),
    },
    clock,
  );
  const lease: VoiceLease = async (kind, signal, execute) => {
    state.kind = kind;
    return signal.aborted
      ? ({ status: "unavailable" } as const)
      : execute(ticket);
  };
  return {
    token,
    ticket,
    state,
    controller,
    db,
    clock,
    dispatcher,
    lease,
    calendar,
  };
}

export const voiceOptions = {
  timeZone: "America/Guatemala",
  visibility: "PRIVATE",
};
export const voicePrivacy = {
  microphone: true,
  notices: false,
  name: false,
  case: false,
  address: false,
  time: false,
  reason: false,
  rate: 1,
};
