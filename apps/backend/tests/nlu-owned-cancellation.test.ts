import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { generateOpaqueToken } from "../src/opaque-token.js";
import {
  prepareOwnedCancellation,
  prepareQuotedCancellation,
} from "../src/timed-appointment-mutation.js";
import { holdRpoWriteAuthority } from "../src/rpo-write-authority.js";

vi.mock("../src/rpo-write-authority.js", () => ({
  holdRpoWriteAuthority: vi.fn(),
}));

function synthetic(title = "Consulta ficticia") {
  const owner = randomUUID(),
    id = randomUUID(),
    token = generateOpaqueToken();
  const state = {
    now: 1800000000000,
    version: 3,
    session: randomUUID(),
    actor: owner,
    expiredWhileLocked: false,
    revoked: false,
    duplicate: false,
    civil: false,
  };
  const writes: Array<{ sql: string; values: unknown[] }> = [];
  const tx = {
    async $queryRaw(parts: TemplateStringsArray, ...values: unknown[]) {
      const sql = parts.join("?");
      if (sql.includes("FROM auth_sessions"))
        return state.revoked ? [] : [{ id: state.session }];
      if (sql.includes("UPDATE auth_sessions"))
        return [{ user_id: state.actor, id: state.session }];
      if (sql.includes("FROM civil_appointments"))
        return state.civil ? [{ id: randomUUID() }] : [];
      if (sql.includes("FROM timed_appointments")) {
        expect(sql).toContain("owner_id = ?");
        if (values[1] !== owner || (values[0] !== id && values[0] !== title))
          return [];
        if (sql.includes("WHERE title")) {
          expect(sql).toContain("LIMIT 2");
          if (state.duplicate) return [{ id }, { id: randomUUID() }];
        }
        return [
          {
            id,
            title,
            time_zone: "America/Guatemala",
            version: state.version,
            starts_at: new Date(1800090000000),
          },
        ];
      }
      if (
        sql.includes("FROM appointment_assignments") &&
        state.expiredWhileLocked
      )
        state.now += 300000;
      return [];
    },
    async $executeRaw(parts: TemplateStringsArray, ...values: unknown[]) {
      writes.push({ sql: parts.join("?"), values });
      return 1;
    },
  };
  const db = {
    $transaction: (work: (t: typeof tx) => unknown) => work(tx),
  } as unknown as PrismaClient;
  const prepare = () =>
    prepareOwnedCancellation(db, token, id, () => new Date(state.now));
  vi.mocked(holdRpoWriteAuthority).mockResolvedValue(false);
  return { db, prepare, token, state, writes };
}

async function setup() {
  const fixture = synthetic();
  const handle = (await fixture.prepare())!;
  const { operation, proposalId } = handle.view;
  const answer = { operation, proposalId, confirmed: true };
  return {
    ...fixture,
    handle,
    answer,
    confirm: () => handle.confirmButton(fixture.token, answer),
  };
}

describe("authenticated owner cancellation preview and receipt", () => {
  it("never substitutes a different owner or a revoked session", async () => {
    const { state, prepare } = synthetic();
    state.actor = randomUUID();
    expect(await prepare()).toBeNull();
    state.revoked = true;
    expect(await prepare()).toBeNull();
  });

  it("requires an exact button confirmation and respects RPO", async () => {
    const { handle, token, answer, confirm, writes } = await setup();
    for (const change of [
      { confirmed: false },
      { proposalId: randomUUID() },
      { text: "sí" },
      { operation: { ...answer.operation, version: "4" } },
      { operation: { ...answer.operation, representation: "otro" } },
    ]) {
      expect(
        await handle.confirmButton(token, { ...answer, ...change }),
      ).toEqual({ status: "invalid" });
    }
    expect(await confirm()).toEqual({ status: "unavailable" });
    expect(writes).toHaveLength(0);
    handle.discard();
    expect(await confirm()).toEqual({ status: "invalid" });
  });

  it("checks identity, version and expiry after waiting for locks", async () => {
    for (const change of [
      { session: randomUUID() },
      { version: 4 },
      { expiredWhileLocked: true },
      { revoked: true },
    ]) {
      const { state, confirm, writes } = await setup();
      vi.mocked(holdRpoWriteAuthority).mockResolvedValue(true);
      Object.assign(state, change);
      expect(["unauthorized", "version-conflict"]).toContain(
        (await confirm()).status,
      );
      expect(writes).toHaveLength(0);
    }
  });

  it("uses the proposal UUID as the existing transactional receipt key", async () => {
    const { answer, confirm, writes } = await setup();
    vi.mocked(holdRpoWriteAuthority).mockResolvedValue(true);
    expect(await confirm()).toEqual({ status: "applied", version: 4 });
    expect(await confirm()).toEqual({ status: "invalid" });
    const receipts = writes.filter((w) =>
      w.sql.includes("INSERT INTO timed_appointment_mutation_receipts"),
    );
    expect(receipts).toHaveLength(1);
    expect(receipts[0].values[1]).toBe(answer.proposalId);
    expect(
      writes.filter((w) => w.sql.includes("UPDATE timed_appointments")),
    ).toHaveLength(1);
  });
});

it("resolves a unique exact quote only from a single owner command", async () => {
  const { db, token, state, writes } = synthetic();
  const text = "Cancela la cita «Consulta ficticia»";
  const candidate = { intent: "CANCEL_EVENT", title: "Consulta ficticia" };
  const resolve = (source: string, data: unknown) =>
    prepareQuotedCancellation(
      db,
      token,
      source,
      data,
      () => new Date(state.now),
    );
  expect((await resolve(text, candidate))?.view.title).toBe(candidate.title);
  for (const bad of [
    "No " + text,
    text + " y borra otra",
    "Cancelar otra",
    "sí",
  ]) {
    expect(await resolve(bad, candidate)).toBeNull();
  }
  expect(
    await resolve(text, { ...candidate, appointmentId: randomUUID() }),
  ).toBeNull();
  expect(await resolve(text, { ...candidate, title: "Otra" })).toBeNull();
  state.civil = true;
  expect(await resolve(text, candidate)).toBeNull();
  state.civil = false;
  state.duplicate = true;
  expect(await resolve(text, candidate)).toBeNull();
  expect(writes).toHaveLength(0);
});

it("accepts typographic quotes only for the exact Unicode literal", async () => {
  const title = "📅 Revisión ficticia";
  const { db, token, state, writes } = synthetic(title);
  const candidate = { intent: "CANCEL_EVENT", title };
  const resolve = (text: string, data: unknown = candidate) =>
    prepareQuotedCancellation(db, token, text, data, () => new Date(state.now));
  for (const [left, right] of [
    ["«", "»"],
    ['"', '"'],
    ["“", "”"],
  ]) {
    const handle = await resolve(
      `Por favor cancela la cita ${left}${title}${right}`,
    );
    expect(handle?.view.title).toBe(title);
    handle?.discard();
  }
  for (const text of [
    `Cancela “${title}»`,
    `Cancela «${title}”`,
    `Cancela “${title}"`,
    `Cancela “${title} “otra””`,
    `Cancela «${title} “otra”»`,
    `Cancela “ ${title}”`,
    `Cancela “${title}; otra”`,
    `Cancela “${title}” y cancela otra`,
  ])
    expect(await resolve(text)).toBeNull();
  expect(
    await resolve(`Cancela “${title}”`, { ...candidate, title: "otra" }),
  ).toBeNull();
  expect(writes).toHaveLength(0);
});

it.runIf(process.env.AGENDA_SYNTHETIC_REFERENCE_MODEL === "1")(
  "passes a synthetic Python inference result through owner resolution, without confirmation",
  async () => {
    const { execFileSync } = await import("node:child_process");
    const { db, token, state, writes } = synthetic();
    const text = "Cancela la cita «Consulta ficticia»";
    const infer = [
      "import json,sys,torch",
      "from agenda_nlu.auto_pipeline import local_directory,read,current_model",
      "from agenda_nlu.quoted_reference import cancellation_candidate",
      "from agenda_nlu.pilot import digest",
      "torch.set_num_threads(1)",
      "root=local_directory()/'weak'",
      "import os,re",
      "name=os.environ['AGENDA_REFERENCE_VERSION']",
      "assert re.fullmatch(r'curated-[0-9a-f]{16}',name)",
      "model=root/name",
      "report=read(model/'references.json')",
      "assert report['baseline']==current_model(root).name",
      "assert report['hybrid']['baseline_sha256']==digest((model/'tensors.npz').read_bytes())",
      "print(json.dumps(cancellation_candidate(sys.stdin.buffer.read().decode('utf8'),model)))",
    ].join("\n");
    const value = execFileSync("python", ["-c", infer], {
      input: text,
      encoding: "utf8",
      timeout: 30000,
      windowsHide: true,
    });
    const handle = await prepareQuotedCancellation(
      db,
      token,
      text,
      JSON.parse(value),
      () => new Date(state.now),
    );
    expect(handle?.view.title).toBe("Consulta ficticia");
    expect(writes).toHaveLength(0);
    handle?.discard();
  },
  35000,
);
