import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { prepareQuotedCompletion } from "../src/appointment-completion.js";
import { generateOpaqueToken } from "../src/opaque-token.js";
import { holdRpoWriteAuthority } from "../src/rpo-write-authority.js";

vi.mock("../src/rpo-write-authority.js", () => ({
  holdRpoWriteAuthority: vi.fn(),
}));

function synthetic() {
  const owner = randomUUID(),
    calendar = randomUUID(),
    appointment = randomUUID(),
    token = generateOpaqueToken();
  const text = "Marca como realizada la cita «Visita ficticia»";
  const candidate = { intent: "COMPLETE_EVENT", title: "Visita ficticia" };
  const state = {
    now: 1800000000000,
    actor: owner,
    session: randomUUID(),
    revoked: false,
    calendar: true,
    version: 3,
    revision: 0,
    civil: false,
    duplicates: false,
    assigned: false,
    pending: false,
    uncertain: false,
    advanceAtLock: false,
    onLock: undefined as (() => void) | undefined,
  };
  const writes: Array<{ sql: string; values: unknown[] }> = [];
  const tx = {
    async $queryRaw(parts: TemplateStringsArray, ...values: unknown[]) {
      const sql = parts.join("?");
      if (sql.includes("FROM auth_sessions"))
        return state.revoked ? [] : [{ id: state.session }];
      if (sql.includes("UPDATE auth_sessions"))
        return state.revoked
          ? []
          : [{ user_id: state.actor, id: state.session }];
      if (sql.includes("FROM calendars"))
        return state.calendar && values[0] === owner ? [{ id: calendar }] : [];
      if (sql.includes("FROM civil_appointments"))
        return state.civil ? [{ id: randomUUID() }] : [];
      if (sql.includes("FROM timed_appointments")) {
        if (sql.includes("FOR SHARE")) {
          if (values[0] !== owner || values[1] !== candidate.title) return [];
          const row = {
            id: appointment,
            title: candidate.title,
            starts_at: new Date(1800090000000),
            time_zone: "America/Guatemala",
            version: state.version,
            completion_revision: state.revision,
          };
          return state.duplicates ? [row, { ...row, id: randomUUID() }] : [row];
        }
        if (values[0] !== appointment || values[1] !== owner) return [];
        return [
          {
            version: state.version,
            completion_revision: state.revision,
            cancelled_at: null,
            deleted_at: null,
            completed_at: null,
          },
        ];
      }
      if (sql.includes("FROM timed_appointment_mutation_receipts")) return [];
      if (sql.includes("UNION ALL"))
        return state.assigned || state.pending || state.uncertain
          ? [{ id: randomUUID() }]
          : [];
      if (sql.includes("FROM appointment_assignments")) {
        if (state.advanceAtLock) state.now += 300000;
        state.onLock?.();
        return state.assigned ? [{ id: randomUUID() }] : [];
      }
      if (sql.includes("FROM appointment_change_requests"))
        return state.pending
          ? [{ id: randomUUID(), expires_at: new Date(state.now + 60000) }]
          : [];
      if (sql.includes("delivery_attempted_at IS NOT NULL"))
        return state.uncertain ? [{ id: randomUUID() }] : [];
      return [];
    },
    async $executeRaw(parts: TemplateStringsArray, ...values: unknown[]) {
      writes.push({ sql: parts.join("?"), values });
      return 1;
    },
  };
  const db = {
    $transaction: (work: (value: typeof tx) => unknown) => work(tx),
  } as unknown as PrismaClient;
  const prepare = (source = text, data: unknown = candidate) =>
    prepareQuotedCompletion(db, token, source, data, () => new Date(state.now));
  vi.mocked(holdRpoWriteAuthority).mockResolvedValue(true);
  return { state, writes, token, text, candidate, prepare };
}

async function setup() {
  const f = synthetic();
  const handle = (await f.prepare())!;
  expect(handle).not.toBeNull();
  const answer = {
    proposalId: handle.view.proposalId,
    operation: handle.view.operation,
    confirmed: true,
  };
  return {
    ...f,
    handle,
    answer,
    confirm: () => handle.confirmButton(f.token, answer),
  };
}

describe("owned quoted completion", () => {
  it("accepts typographic quotes only for the exact Unicode literal", async () => {
    const f = synthetic();
    f.candidate.title = "📅 Revisión ficticia";
    for (const [left, right] of [
      ["«", "»"],
      ['"', '"'],
      ["“", "”"],
    ]) {
      const handle = await f.prepare(
        `Completa la cita ${left}${f.candidate.title}${right}`,
      );
      expect(handle?.view.title).toBe(f.candidate.title);
      handle?.discard();
    }
    for (const text of [
      `Completa “${f.candidate.title}»`,
      `Completa «${f.candidate.title}”`,
      `Completa “${f.candidate.title}"`,
      `Completa “${f.candidate.title} “otra””`,
      `Completa «${f.candidate.title} “otra”»`,
      `Completa “ ${f.candidate.title}”`,
      `Completa “${f.candidate.title}; otra”`,
      `Completa “${f.candidate.title}” y cancela otra`,
    ])
      expect(await f.prepare(text)).toBeNull();
    expect(
      await f.prepare(`Completa “${f.candidate.title}”`, {
        ...f.candidate,
        title: "otra",
      }),
    ).toBeNull();
    expect(f.writes).toHaveLength(0);
  });
  it("prepares only an exact authorized unique timed target, without writes", async () => {
    const f = synthetic();
    expect((await f.prepare())?.view.title).toBe(f.candidate.title);
    for (const source of [
      "No " + f.text,
      f.text + " y cancela otra",
      "Completa la cita",
      "Completa « Visita ficticia»",
    ])
      expect(await f.prepare(source)).toBeNull();
    for (const data of [
      { ...f.candidate, title: "Distinta" },
      { ...f.candidate, intent: "CANCEL_EVENT" },
      { ...f.candidate, appointmentId: randomUUID() },
    ])
      expect(await f.prepare(f.text, data)).toBeNull();
    for (const change of [
      { civil: true },
      { duplicates: true },
      { assigned: true },
      { pending: true },
      { uncertain: true },
      { revoked: true },
      { calendar: false },
      { actor: randomUUID() },
    ]) {
      const test = synthetic();
      Object.assign(test.state, change);
      expect(await test.prepare()).toBeNull();
      expect(test.writes).toHaveLength(0);
    }
    expect(f.writes).toHaveLength(0);
  });

  it("requires the exact explicit confirmation and fails closed on RPO", async () => {
    const f = await setup();
    for (const change of [
      { confirmed: false },
      { proposalId: randomUUID() },
      { operation: { ...f.answer.operation, version: "4" } },
      { operation: { ...f.answer.operation, representation: "other" } },
      { text: "sí" },
    ])
      expect(
        await f.handle.confirmButton(f.token, { ...f.answer, ...change }),
      ).toEqual({ status: "invalid" });
    vi.mocked(holdRpoWriteAuthority).mockResolvedValue(false);
    expect(await f.confirm()).toEqual({ status: "unavailable" });
    expect(f.writes).toHaveLength(0);
    f.handle.discard();
    expect(await f.confirm()).toEqual({ status: "invalid" });
  });

  it("rechecks identity, version, revision, ambiguity and blockers under locks", async () => {
    for (const [change, expected] of [
      [{ session: randomUUID() }, "unauthorized"],
      [{ revoked: true }, "unauthorized"],
      [{ version: 4 }, "version-conflict"],
      [{ revision: 1 }, "state-conflict"],
      [{ civil: true }, "state-conflict"],
      [{ duplicates: true }, "state-conflict"],
      [{ assigned: true }, "unavailable"],
      [{ pending: true }, "unavailable"],
      [{ uncertain: true }, "unavailable"],
      [{ advanceAtLock: true }, "unauthorized"],
    ] as const) {
      const f = await setup();
      Object.assign(f.state, change);
      expect((await f.confirm()).status).toBe(expected);
      expect(f.writes).toHaveLength(0);
    }
    const f = await setup();
    f.state.onLock = f.handle.discard;
    expect(await f.confirm()).toEqual({ status: "unauthorized" });
    expect(f.writes).toHaveLength(0);
  });

  it("serializes confirmation and writes exactly once including receipt and audit", async () => {
    const f = await setup();
    let release!: (value: boolean) => void;
    vi.mocked(holdRpoWriteAuthority).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const first = f.confirm();
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    expect(await f.confirm()).toEqual({ status: "invalid" });
    release(true);
    expect(await first).toEqual({
      status: "completed",
      version: 3,
      completionRevision: 1,
    });
    expect(await f.confirm()).toEqual({ status: "invalid" });
    expect(f.writes).toHaveLength(5);
    for (const fragment of [
      "UPDATE reminder_outbox",
      "UPDATE scheduled_reminders",
      "UPDATE timed_appointments",
      "INSERT INTO timed_appointment_mutation_receipts",
      "INSERT INTO timed_appointment_audit",
    ])
      expect(
        f.writes.filter((write) => write.sql.includes(fragment)),
      ).toHaveLength(1);
    expect(
      f.writes.find((write) => write.sql.includes("mutation_receipts"))
        ?.values[1],
    ).toBe(f.answer.proposalId);
  });
});
