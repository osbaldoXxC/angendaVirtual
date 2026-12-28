import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { checkedCivilFields } from "../src/nlu-civil-input.js";
import { prepareCivilCreation } from "../src/nlu-civil-creation.js";
import { generateOpaqueToken } from "../src/opaque-token.js";
import { holdRpoWriteAuthority } from "../src/rpo-write-authority.js";

vi.mock("../src/rpo-write-authority.js", () => ({
  holdRpoWriteAuthority: vi.fn(),
}));

const clock = () => new Date("2028-01-01T02:00:00Z");
const controls = { visibility: "PRIVATE" };
function fields(text: string, slots: Record<string, string>) {
  const entities = Object.entries(slots).map(([label, value]) => {
    const offset = text.indexOf(value);
    if (offset < 0) throw Error("Missing synthetic span");
    const start = Array.from(text.slice(0, offset)).length;
    return { label, value, start, end: start + Array.from(value).length };
  });
  return { text, prediction: { intent: "CREATE_EVENT", entities } };
}
function dateOnly(day = "2028-05-20", relative = false) {
  const text = `Agenda «📅 Visita» ${relative ? "" : "el "}${day} sin hora para revisar cuentas en oficina modalidad virtual`;
  return fields(text, {
    EVENT_TITLE: "📅 Visita",
    DATE: day,
    EVENT_TYPE: "sin hora",
    REASON: "revisar cuentas",
    LOCATION: "oficina",
    MODALITY: "virtual",
  });
}
function allDay(
  first = "2028-02-28",
  last = "2028-02-29",
  availability = "libre",
) {
  const text = `Agenda «📅 Visita» del ${first} al ${last} inclusive todo el día ${availability} para revisar cuentas en oficina modalidad virtual`;
  return fields(text, {
    EVENT_TITLE: "📅 Visita",
    DATE: first,
    END_DATE: last,
    EVENT_TYPE: "todo el día",
    AVAILABILITY: availability,
    REASON: "revisar cuentas",
    LOCATION: "oficina",
    MODALITY: "virtual",
  });
}

describe("civil NLU literal input", () => {
  it("accepts an in-person civil appointment without an address", () => {
    const item = dateOnly();
    const text = item.text.replace("modalidad virtual", "modalidad presencial");
    const candidate = fields(text, {
      EVENT_TITLE: "📅 Visita",
      DATE: "2028-05-20",
      EVENT_TYPE: "sin hora",
      REASON: "revisar cuentas",
      LOCATION: "oficina",
      MODALITY: "presencial",
    });
    expect(
      checkedCivilFields(text, candidate.prediction, controls, clock()),
    ).toMatchObject({ type: "DATE_ONLY", modality: "IN_PERSON" });
  });
  it("requires the exact priority after a Unicode title and cross-checks the separate controls", () => {
    const item = dateOnly();
    const text = item.text + " con prioridad ALTA.";
    const start = Array.from(text.slice(0, text.indexOf("ALTA"))).length;
    const mention = { label: "PRIORITY", value: "ALTA", start, end: start + 4 };
    const candidate = {
      ...item.prediction,
      entities: [...item.prediction.entities, mention],
    };
    expect(
      checkedCivilFields(text, candidate, controls, clock())?.priority,
    ).toBe("HIGH");
    expect(
      checkedCivilFields(
        text,
        candidate,
        { ...controls, priority: "HIGH" },
        clock(),
      )?.priority,
    ).toBe("HIGH");
    expect(
      checkedCivilFields(
        text,
        candidate,
        { ...controls, priority: "LOW" },
        clock(),
      ),
    ).toBeNull();
    expect(
      checkedCivilFields(text, item.prediction, controls, clock()),
    ).toBeNull();
    expect(
      checkedCivilFields(item.text, candidate, controls, clock()),
    ).toBeNull();
    for (const bad of [
      { ...mention, value: "baja" },
      { ...mention, start: start + 1 },
      { ...mention, ownerId: randomUUID() },
    ]) {
      expect(
        checkedCivilFields(
          text,
          { ...candidate, entities: [...item.prediction.entities, bad] },
          controls,
          clock(),
        ),
      ).toBeNull();
    }
    expect(
      checkedCivilFields(
        text,
        { ...candidate, entities: [...candidate.entities, mention] },
        controls,
        clock(),
      ),
    ).toBeNull();
  });
  it("preserves code-point offsets and civil dates without inventing time or zone", () => {
    const item = dateOnly();
    const actual = checkedCivilFields(
      item.text,
      item.prediction,
      controls,
      clock(),
    );
    expect(actual).toMatchObject({
      type: "DATE_ONLY",
      startDate: "2028-05-20",
      title: "📅 Visita",
      visibility: "PRIVATE",
      priority: "NORMAL",
      modality: "VIRTUAL",
    });
    for (const key of ["startsAt", "endsAt", "timeZone", "endDate", "busy"])
      expect(actual).not.toHaveProperty(key);
    const shifted = structuredClone(item.prediction);
    shifted.entities.find((e) => e.label === "DATE")!.start++;
    expect(
      checkedCivilFields(item.text, shifted, controls, clock()),
    ).toBeNull();
    expect(
      checkedCivilFields(
        item.text,
        { ...item.prediction, ownerId: randomUUID() },
        controls,
        clock(),
      ),
    ).toBeNull();
    expect(
      checkedCivilFields(item.text, item.prediction, {}, clock()),
    ).toBeNull();
    expect(
      checkedCivilFields(
        item.text,
        item.prediction,
        { visibility: "SHARED" },
        clock(),
      )?.visibility,
    ).toBe("SHARED");
  });
  it("requires zone only for relative dates and uses the supplied reference clock", () => {
    const item = dateOnly("mañana", true);
    expect(
      checkedCivilFields(item.text, item.prediction, controls, clock()),
    ).toBeNull();
    const relative = { ...controls, timeZone: "America/Guatemala" };
    expect(
      checkedCivilFields(item.text, item.prediction, relative, clock())
        ?.startDate,
    ).toBe("2028-01-01");
    expect(
      checkedCivilFields(
        item.text,
        item.prediction,
        { ...relative, timeZone: "America/No_Existe" },
        clock(),
      ),
    ).toBeNull();
    for (const day of ["ayer", "hace dos días", "en 01 día"]) {
      const bad = dateOnly(day, true);
      expect(
        checkedCivilFields(bad.text, bad.prediction, relative, clock()),
      ).toBeNull();
    }
  });
  it("converts an inclusive leap-day range to an exclusive civil end", () => {
    for (const [word, busy] of [
      ["ocupado", true],
      ["libre", false],
    ] as const) {
      const item = allDay("2028-02-28", "2028-02-29", word);
      expect(
        checkedCivilFields(item.text, item.prediction, controls, clock()),
      ).toMatchObject({
        type: "ALL_DAY",
        startDate: "2028-02-28",
        endDate: "2028-03-01",
        busy,
      });
    }
    for (const [first, last] of [
      ["2028-02-30", "2028-03-01"],
      ["2028-03-01", "2028-02-29"],
      ["9999-12-30", "9999-12-31"],
    ]) {
      const item = allDay(first, last);
      expect(
        checkedCivilFields(item.text, item.prediction, controls, clock()),
      ).toBeNull();
    }
    const item = allDay();
    const wrong = structuredClone(item.prediction);
    wrong.entities.find((e) => e.label === "END_DATE")!.value = "2028-03-01";
    expect(checkedCivilFields(item.text, wrong, controls, clock())).toBeNull();
  });
});

function fixture(delegated = false) {
  const owner = randomUUID(),
    actor = delegated ? randomUUID() : owner,
    calendar = randomUUID(),
    token = generateOpaqueToken();
  const state = {
    now: Date.parse("2028-01-01T02:00:00Z"),
    session: randomUUID(),
    active: true,
    expireDuringCalendar: false,
  };
  const writes: Array<{ sql: string; values: unknown[] }> = [];
  const tx = {
    async $queryRaw(strings: TemplateStringsArray, ...values: unknown[]) {
      const sql = strings.join("?");
      if (sql.includes("FROM auth_sessions"))
        return state.active ? [{ id: state.session }] : [];
      if (sql.includes("UPDATE auth_sessions"))
        return state.active ? [{ id: state.session, user_id: actor }] : [];
      if (sql.includes("FROM calendars")) {
        if (state.expireDuringCalendar) state.now += 300_000;
        return values.includes(owner) || values.includes(calendar)
          ? [{ id: calendar }]
          : [];
      }
      return [];
    },
    async $executeRaw(strings: TemplateStringsArray, ...values: unknown[]) {
      writes.push({ sql: strings.join("?"), values });
      return 1;
    },
  };
  const database = {
    $transaction: (fn: (txArg: typeof tx) => unknown) => fn(tx),
  } as unknown as PrismaClient;
  const item = dateOnly();
  const prepare = (
    selection = owner,
    settings: unknown = controls,
    referenceMs?: number,
  ) =>
    prepareCivilCreation(
      database,
      token,
      selection,
      item.text,
      item.prediction,
      settings,
      () => new Date(state.now),
      referenceMs,
    );
  vi.mocked(holdRpoWriteAuthority).mockResolvedValue(false);
  return {
    owner,
    actor,
    calendar,
    token,
    state,
    writes,
    database,
    item,
    prepare,
  };
}

async function setup() {
  const ctx = fixture();
  const handle = await ctx.prepare();
  if (!handle) throw Error("Expected civil proposal");
  const answer = {
    proposalId: handle.view.proposalId,
    operation: handle.view.operation,
    confirmed: true,
  };
  return {
    ...ctx,
    handle,
    answer,
    confirm: () => handle.confirmButton(ctx.token, answer),
  };
}

describe("civil NLU proposal and confirmation", () => {
  it("offers only an owned civil proposal with no time fields or writes", async () => {
    const ctx = fixture();
    const handle = await ctx.prepare();
    expect(handle).not.toBeNull();
    expect(handle!.view.fields).toMatchObject({
      type: "DATE_ONLY",
      startDate: "2028-05-20",
      visibility: "PRIVATE",
    });
    for (const key of ["startsAt", "endsAt", "timeZone"])
      expect(handle!.view.fields).not.toHaveProperty(key);
    expect(ctx.writes).toHaveLength(0);
    const delegated = fixture(true);
    expect(
      await delegated.prepare(delegated.owner, { visibility: "SHARED" }),
    ).toBeNull();
    expect(delegated.writes).toHaveLength(0);
    handle!.discard();
  });
  it("binds an explicit reference for a relative proposal", async () => {
    const ctx = fixture();
    const item = dateOnly("mañana", true);
    const reference = Date.parse("2028-03-12T07:30:00Z");
    const handle = await prepareCivilCreation(
      ctx.database,
      ctx.token,
      ctx.owner,
      item.text,
      item.prediction,
      { visibility: "PRIVATE", timeZone: "America/Los_Angeles" },
      () => new Date(ctx.state.now),
      reference,
    );
    expect(handle?.view.fields).toMatchObject({
      type: "DATE_ONLY",
      startDate: "2028-03-12",
    });
    expect(handle?.view.fields).not.toHaveProperty("timeZone");
    handle?.discard();
  });
  it("blocks altered confirmations and RPO-denied writes", async () => {
    const { handle, token, answer, confirm, writes } = await setup();
    for (const altered of [
      { confirmed: false },
      { proposalId: randomUUID() },
      { operation: { ...answer.operation, representation: "cambio" } },
      { extra: "dato" },
    ])
      expect(
        (await handle.confirmButton(token, { ...answer, ...altered })).status,
      ).toBe("invalid");
    expect((await confirm()).status).toBe("unavailable");
    expect(writes).toHaveLength(0);
    handle.discard();
    expect((await confirm()).status).toBe("invalid");
  });
  it("expires, revalidates session, and respects discard without writing", async () => {
    for (const change of [
      "deadline",
      "session",
      "revoked",
      "wait",
      "discard",
    ] as const) {
      const { state, handle, confirm, writes } = await setup();
      vi.mocked(holdRpoWriteAuthority).mockResolvedValue(true);
      if (change === "deadline") state.now = handle.view.expiresAt;
      if (change === "session") state.session = randomUUID();
      if (change === "revoked") state.active = false;
      if (change === "wait") state.expireDuringCalendar = true;
      if (change === "discard") handle.discard();
      const result = await confirm();
      expect(["invalid", "unauthorized"]).toContain(result.status);
      expect(writes).toHaveLength(0);
    }
  });
  it("permits one confirmation only and writes one civil appointment", async () => {
    const { confirm, writes, answer } = await setup();
    vi.mocked(holdRpoWriteAuthority).mockResolvedValue(true);
    const outcomes = await Promise.all([confirm(), confirm()]);
    expect(outcomes.map((result) => result.status).sort()).toEqual([
      "created",
      "invalid",
    ]);
    expect((await confirm()).status).toBe("invalid");
    expect(
      writes.filter((entry) =>
        entry.sql.includes("INSERT INTO civil_appointments"),
      ),
    ).toHaveLength(1);
    const receipts = writes.filter((entry) =>
      entry.sql.includes("INSERT INTO civil_appointment_requests"),
    );
    expect(receipts).toHaveLength(1);
    expect(receipts[0].values).toContain(answer.proposalId);
  });
});
