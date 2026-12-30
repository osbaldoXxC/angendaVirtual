import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { NluProposalTurn } from "../src/nlu-proposal-turn.js";
import { checkedCreationFields } from "../src/nlu-creation-input.js";
import { prepareTimedCreation } from "../src/nlu-timed-creation.js";
import { generateOpaqueToken } from "../src/opaque-token.js";
import { holdRpoWriteAuthority } from "../src/rpo-write-authority.js";

vi.mock("../src/rpo-write-authority.js", () => ({
  holdRpoWriteAuthority: vi.fn(),
}));
const controls = { timeZone: "America/Guatemala", visibility: "PRIVATE" };
function example(day = "2028-05-20", time = "14:30", article = true) {
  const text =
    'Crea una cita titulada "📅 Revisión" ' +
    (article ? "el " : "") +
    day +
    " a las " +
    time +
    ", motivo: informe, lugar: oficina, modalidad: presencial, dirección: calle Pino 12";
  const entities = Object.entries({
    EVENT_TITLE: "📅 Revisión",
    DATE: day,
    TIME: time,
    REASON: "informe",
    LOCATION: "oficina",
    MODALITY: "presencial",
    ADDRESS: "calle Pino 12",
  }).map(([label, value]) => {
    const start = Array.from(text.slice(0, text.indexOf(value))).length;
    return { label, value, start, end: start + Array.from(value).length };
  });
  return { text, prediction: { intent: "CREATE_EVENT", entities } };
}

describe("NLU literal timed fields", () => {
  it("uses elapsed minutes at midnight and across DST and validates the original duration span", () => {
    function parse(
      day: string,
      start: string,
      length: string,
      timeZone = "America/Guatemala",
      offset?: string,
      shift = 0,
    ) {
      const text = `Agenda «📅 Taller» el ${day} a las ${start} durante ${length}, motivo: informe, lugar: oficina, modalidad: virtual`;
      const entities = Object.entries({
        EVENT_TITLE: "📅 Taller",
        DATE: day,
        TIME: start,
        DURATION: length,
        REASON: "informe",
        LOCATION: "oficina",
        MODALITY: "virtual",
      }).map(([label, value]) => {
        const first =
          Array.from(text.slice(0, text.indexOf(value))).length +
          (label === "DURATION" ? shift : 0);
        return {
          label,
          value,
          start: first,
          end: first + Array.from(value).length,
        };
      });
      return checkedCreationFields(
        text,
        { intent: "CREATE_EVENT", entities },
        { ...controls, timeZone, selectedOffset: offset },
      );
    }
    expect(parse("2028-02-29", "23:45", "una hora y media")?.endsAt).toBe(
      "2028-03-01T01:15:00-06:00",
    );
    expect(
      parse("2028-05-20", "14:30", "cuarenta y cinco minutos")?.endsAt,
    ).toBe("2028-05-20T15:15:00-06:00");
    expect(parse("2028-05-20", "14:30", "dos horas y cuarto")?.endsAt).toBe(
      "2028-05-20T16:45:00-06:00",
    );
    expect(parse("2028-05-20", "14:30", "una hora y 60 minutos")?.endsAt).toBe(
      "2028-05-20T16:30:00-06:00",
    );
    expect(
      parse("2028-03-12", "01:30", "una hora", "America/New_York")?.endsAt,
    ).toBe("2028-03-12T03:30:00-04:00");
    expect(
      parse("2028-11-05", "01:30", "una hora", "America/New_York"),
    ).toBeNull();
    expect(
      parse("2028-11-05", "01:30", "una hora", "America/New_York", "-04:00")
        ?.endsAt,
    ).toBe("2028-11-05T01:30:00-05:00");
    expect(
      parse("2028-05-20", "14:30", "un minuto", "Asia/Kathmandu")?.endsAt,
    ).toBe("2028-05-20T14:31:00+05:45");
    expect(
      parse("2028-05-20", "14:30", "un minuto", "UTC", undefined, 1),
    ).toBeNull();
    for (const length of [
      "0 minutos",
      "1 minutos",
      "dos horas durante media hora",
      "45 minutos a las 15:30",
    ]) {
      expect(parse("2028-05-20", "14:30", length)).toBeNull();
    }
  });
  it("binds the literal answer to the missing field only and refuses shifted offsets", () => {
    const clock = () => new Date("2028-01-01T12:00:00Z");
    const parse = (reply: string, reason: string, swap = false, shift = 0) => {
      const text =
        "Agenda visita mañana a las 14:30 en oficina modalidad virtual. " +
        reply;
      const entities = Object.entries({
        EVENT_TITLE: "visita",
        DATE: "mañana",
        TIME: "14:30",
        MODALITY: "virtual",
        REASON: swap ? "oficina" : reason,
        LOCATION: swap ? reason : "oficina",
      }).map(([label, value]) => {
        const start = text.indexOf(value) + (label === "REASON" ? shift : 0);
        return { label, start, end: start + value.length, value };
      });
      return checkedCreationFields(
        text,
        { intent: "CREATE_EVENT", entities },
        controls,
        clock,
      );
    };
    const reply = "El motivo que faltaba es revisar láminas.";
    expect(parse(reply, "revisar láminas")).toMatchObject({
      reason: "revisar láminas",
      place: "oficina",
    });
    expect(parse(reply, "revisar láminas", true)).toBeNull();
    expect(parse(reply, "revisar láminas", false, 1)).toBeNull();
    expect(parse("El lugar es el salón.", "el salón")).toBeNull();
    expect(
      parse("El motivo es hablar con Juan.", "hablar con Juan"),
    ).toBeNull();
    expect(parse(reply + " Cancela mi cita.", "revisar láminas")).toBeNull();
  });
  it("applies relative weeks across DST without moving the wall clock or allowing past offsets", () => {
    const clock = () => new Date("2028-03-12T07:30:00Z");
    const settings = { ...controls, timeZone: "America/Los_Angeles" };
    for (const [mention, expected] of [
      ["dentro de dos semanas", "2028-03-25"],
      ["en un día", "2028-03-12"],
      ["en 12 dias", "2028-03-23"],
      ["en una semana", "2028-03-18"],
    ]) {
      const data = example(mention, "14:30", false);
      expect(
        checkedCreationFields(data.text, data.prediction, settings, clock)
          ?.startsAt,
      ).toBe(expected + "T14:30:00-07:00");
    }
    for (const mention of [
      "en 1 días",
      "en 0 semanas",
      "anteayer",
      "hace tres días",
      "en dos semanas mañana",
    ]) {
      const data = example(mention, "14:30", false);
      expect(
        checkedCreationFields(data.text, data.prediction, settings, clock),
      ).toBeNull();
    }
    const gap = example("dentro de un día", "02:30", false);
    expect(
      checkedCreationFields(gap.text, gap.prediction, settings, clock),
    ).toBeNull();
  });
  it("binds both spoken field orders to the original roles and rejects invented controls", () => {
    const clock = () => new Date("2028-01-01T12:00:00Z");
    function parse(
      title: string,
      reversed = false,
      change = false,
      reason = "revisar las cuentas",
    ) {
      const tail = reversed
        ? `en oficina para ${reason}`
        : `para ${reason} en oficina`;
      const text = `Por favor programa ${title} mañana a las tres de la tarde ${tail} modalidad virtual`;
      const entities = Object.entries({
        EVENT_TITLE: title,
        DATE: "mañana",
        TIME: "tres de la tarde",
        REASON: change ? "oficina" : reason,
        LOCATION: change ? reason : "oficina",
        MODALITY: "virtual",
      }).map(([label, value]) => {
        const start = text.indexOf(value);
        return { label, value, start, end: start + value.length };
      });
      const prediction = { intent: "CREATE_EVENT", entities };
      expect(
        checkedCreationFields(
          text,
          { ...prediction, confirmed: true },
          controls,
          clock,
        ),
      ).toBeNull();
      return checkedCreationFields(text, prediction, controls, clock);
    }
    for (const reversed of [false, true]) {
      expect(parse("reunión de ventas", reversed)).toMatchObject({
        title: "reunión de ventas",
        place: "oficina",
        reason: "revisar las cuentas",
        startsAt: "2028-01-02T15:00:00-06:00",
      });
      expect(parse("reunión de ventas", reversed, true)).toBeNull();
      for (const title of [
        "una cita",
        "un evento",
        "visita con Ana",
        "visita asigna a Luis",
        "visita cada lunes",
      ]) {
        expect(parse(title, reversed), title).toBeNull();
      }
      for (const fragment of [
        "revisar a las tres",
        "revisar la una",
        "revisar las 15",
        "revisar luego compra flores",
      ]) {
        expect(parse("visita", reversed, false, fragment), fragment).toBeNull();
      }
    }
  });
  it("recomputes spoken hours and rejects ambiguous or contradictory times", () => {
    for (const [literal, expected] of [
      ["una y cuarto de la tarde", "13:15"],
      ["12 de la tarde", "12:00"],
      ["doce de la noche", "00:00"],
      ["nueve y media de la mañana", "09:30"],
    ]) {
      const data = example("29 de febrero de 2028", literal);
      expect(
        checkedCreationFields(data.text, data.prediction, controls)?.startsAt,
      ).toBe("2028-02-29T" + expected + ":00-06:00");
    }
    for (const literal of [
      "dos",
      "tres de la noche",
      "doce de la mañana",
      "13 de la tarde",
      "25:00",
      "dos o tres",
    ]) {
      const data = example("29 de febrero de 2028", literal);
      expect(
        checkedCreationFields(data.text, data.prediction, controls),
      ).toBeNull();
    }
  });
  it("resolves relative days using the explicit clock and user time zone", () => {
    const clock = () => new Date("2028-03-12T07:30:00Z");
    for (const [relative, expected] of [
      ["hoy", "2028-03-11"],
      ["mañana", "2028-03-12"],
      ["manana", "2028-03-12"],
      ["pasado mañana", "2028-03-13"],
      ["pasado manana", "2028-03-13"],
      ["PASADO  MAÑANA", "2028-03-13"],
    ]) {
      const data = example(relative, "14:30", false);
      expect(
        checkedCreationFields(
          data.text,
          data.prediction,
          { ...controls, timeZone: "America/Los_Angeles" },
          clock,
        )?.startsAt,
      ).toMatch(new RegExp(`^${expected}T14:30:00`));
      const invalid = example(relative);
      expect(
        checkedCreationFields(
          invalid.text,
          invalid.prediction,
          controls,
          clock,
        ),
      ).toBeNull();
      expect(
        checkedCreationFields(data.text, data.prediction, controls),
      ).toBeNull();
    }
    const gap = example("mañana", "02:30", false);
    expect(
      checkedCreationFields(
        gap.text,
        gap.prediction,
        { ...controls, timeZone: "America/Los_Angeles" },
        clock,
      ),
    ).toBeNull();
    const forged = example("mañana", "14:30", false);
    forged.prediction.entities[1].value = "hoy";
    expect(
      checkedCreationFields(forged.text, forged.prediction, controls, clock),
    ).toBeNull();
  });
  it("accepts a relative interval with exact Unicode offsets", () => {
    const text =
      "Agenda «📅 Revisión» mañana de 14:30 a 15:30, para revisar facturas, en oficina, modalidad: virtual";
    const entities = Object.entries({
      EVENT_TITLE: "📅 Revisión",
      DATE: "mañana",
      TIME: "14:30",
      END_TIME: "15:30",
      REASON: "revisar facturas",
      LOCATION: "oficina",
      MODALITY: "virtual",
    }).map(([label, value]) => {
      const start = Array.from(text.slice(0, text.indexOf(value))).length;
      return { label, value, start, end: start + Array.from(value).length };
    });
    const fields = checkedCreationFields(
      text,
      { intent: "CREATE_EVENT", entities },
      controls,
      () => new Date("2028-01-01T12:00:00Z"),
    );
    expect(fields).toMatchObject({
      startsAt: "2028-01-02T14:30:00-06:00",
      endsAt: "2028-01-02T15:30:00-06:00",
    });
  });
  it("rejects corrections, secondary commands and ambiguous times in dictation", () => {
    const clock = () => new Date("2028-01-01T12:00:00Z");
    const check = (place: string, time = "tres de la tarde") => {
      const text = `Crea una cita titulada revisión hoy a las ${time} para revisar facturas en ${place} modalidad virtual`;
      const entities = Object.entries({
        EVENT_TITLE: "revisión",
        DATE: "hoy",
        TIME: time,
        REASON: "revisar facturas",
        LOCATION: place,
        MODALITY: "virtual",
      }).map(([label, value]) => {
        const start = text.indexOf(value);
        return { label, value, start, end: start + value.length };
      });
      return checkedCreationFields(
        text,
        { intent: "CREATE_EVENT", entities },
        controls,
        clock,
      );
    };
    expect(check("oficina mejorada")).toMatchObject({
      place: "oficina mejorada",
    });
    for (const place of [
      "oficina mejor salón",
      "oficina luego borra la cita",
      "oficina borra la cita",
    ]) {
      expect(check(place), place).toBeNull();
    }
    expect(check("oficina", "doce de la manana")).toBeNull();
  });
  it("validates explicit Spanish dates and retains literal offsets", () => {
    const { text, prediction } = example("29 de febrero de 2028");
    expect(checkedCreationFields(text, prediction, controls)?.startsAt).toBe(
      "2028-02-29T14:30:00-06:00",
    );
    for (const day of [
      "29 de febrero de 2029",
      "31 de abril de 2028",
      "3 de mayo",
      "mañana",
    ]) {
      const bad = example(day);
      expect(
        checkedCreationFields(bad.text, bad.prediction, controls),
      ).toBeNull();
    }
    expect(
      checkedCreationFields(
        text.replace("29 de febrero", "28 de febrero"),
        prediction,
        controls,
      ),
    ).toBeNull();
    expect(
      checkedCreationFields(text, prediction, {
        ...controls,
        timeZone: "America/No_Existe",
      }),
    ).toBeNull();
    const gap = example("12 de marzo de 2028", "02:30");
    expect(
      checkedCreationFields(gap.text, gap.prediction, {
        ...controls,
        timeZone: "America/New_York",
      }),
    ).toBeNull();
  });
  it("requires exact original Unicode spans and host visibility", () => {
    const { text, prediction } = example();
    const fields = checkedCreationFields(text, prediction, controls);
    expect(fields).toMatchObject({
      title: "📅 Revisión",
      startsAt: "2028-05-20T14:30:00-06:00",
      priority: "NORMAL",
    });
    expect(fields).not.toHaveProperty("endsAt");
    expect(
      checkedCreationFields(text, prediction, { timeZone: controls.timeZone }),
    ).toBeNull();
    expect(
      checkedCreationFields(
        text,
        { ...prediction, ownerId: randomUUID() },
        controls,
      ),
    ).toBeNull();
    expect(
      checkedCreationFields("No " + text, prediction, controls),
    ).toBeNull();
    expect(
      checkedCreationFields(
        text.replace("informe", "compras"),
        prediction,
        controls,
      ),
    ).toBeNull();
    prediction.entities[1].start++;
    expect(checkedCreationFields(text, prediction, controls)).toBeNull();
  });
  it("rejects invalid dates, gaps and unselected folds", () => {
    const resolve = (date: string, time: string, selectedOffset?: string) => {
      const { text, prediction } = example(date, time);
      return checkedCreationFields(text, prediction, {
        ...controls,
        timeZone: "America/New_York",
        selectedOffset,
      });
    };
    expect(resolve("2028-02-30", "10:00")).toBeNull();
    expect(resolve("2028-03-12", "02:30")).toBeNull();
    expect(resolve("2028-11-05", "01:30")).toBeNull();
    for (const offset of ["-04:00", "-05:00"]) {
      expect(resolve("2028-11-05", "01:30", offset)?.startsAt).toBe(
        "2028-11-05T01:30:00" + offset,
      );
    }
    expect(resolve("2028-11-05", "01:30", "+03:00")).toBeNull();
  });
});

function fixture(delegated = false) {
  const owner = randomUUID(),
    actor = delegated ? randomUUID() : owner,
    calendar = randomUUID(),
    token = generateOpaqueToken();
  const state = {
    now: Date.parse("2028-01-01T00:00:00Z"),
    session: randomUUID(),
    revision: 1,
    active: true,
    conflict: 0,
    expire: false,
  };
  const writes: Array<{ sql: string; values: unknown[] }> = [];
  const tx = {
    async $queryRaw(strings: TemplateStringsArray, ...values: unknown[]) {
      const sql = strings.join("?");
      if (sql.includes("FROM auth_sessions")) return [{ id: state.session }];
      if (sql.includes("UPDATE auth_sessions"))
        return [{ id: state.session, user_id: actor }];
      if (sql.includes("FROM calendars"))
        return values.includes(owner) ? [{ id: calendar }] : [];
      if (sql.includes("FROM owner_assistant_links"))
        return [
          {
            revision: state.revision,
            status: state.active ? "ACTIVE" : "REVOKED",
          },
        ];
      if (sql.includes("FROM timed_appointments")) {
        if (state.expire) state.now += 300000;
        return state.conflict ? [{ id: "other", version: state.conflict }] : [];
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
  const { text, prediction } = example();
  const prepare = (visibility = delegated ? "SHARED" : "PRIVATE") =>
    prepareTimedCreation(
      database,
      token,
      owner,
      text,
      prediction,
      { ...controls, visibility },
      () => new Date(state.now),
    );
  vi.mocked(holdRpoWriteAuthority).mockResolvedValue(false);
  const turn = new NluProposalTurn(database, () => new Date(state.now));
  const offer = () => turn.creation(token, owner, text, prediction, controls);
  return { state, writes, prepare, token, turn, offer, database, owner };
}

async function setup(delegated = false) {
  const context = fixture(delegated);
  const handle = (await context.prepare())!;
  const { proposalId, operation } = handle.view;
  const answer = { proposalId, operation, confirmed: true };
  const confirm = () => handle.confirmButton(context.token, answer);
  return { ...context, handle, answer, confirm };
}

describe("NLU backend confirmation for creation", () => {
  it("uses the host clock and refuses elapsed times today", async () => {
    const { database, token, owner, state } = fixture();
    const today = example("hoy", "14:30", false);
    state.now = Date.parse("2028-01-01T12:00:00Z");
    const prepare = () =>
      prepareTimedCreation(
        database,
        token,
        owner,
        today.text,
        today.prediction,
        controls,
        () => new Date(state.now),
      );
    const proposal = await prepare();
    expect(proposal?.view.fields.startsAt).toBe("2028-01-01T14:30:00-06:00");
    proposal?.discard();
    state.now = Date.parse("2028-01-01T21:00:00Z");
    expect(await prepare()).toBeNull();
  });
  it("blocks absent authority and altered confirmation data", async () => {
    const { handle, token, answer, confirm, writes } = await setup();
    for (const altered of [
      { confirmed: false },
      { token: "sí" },
      { proposalId: randomUUID() },
      { operation: { ...answer.operation, representation: "changed" } },
    ]) {
      expect(
        await handle.confirmButton(token, { ...answer, ...altered }),
      ).toEqual({ status: "invalid" });
    }
    expect(await confirm()).toEqual({ status: "unavailable" });
    expect(writes).toHaveLength(0);
    handle.discard();
    expect(await confirm()).toEqual({ status: "invalid" });
  });
  it("only admits the current delegation and shared visibility", async () => {
    const { state, prepare, confirm, writes } = await setup(true);
    expect(await prepare("PRIVATE")).toBeNull();
    vi.mocked(holdRpoWriteAuthority).mockResolvedValue(true);
    state.revision++;
    expect((await confirm()).status).toBe("unauthorized");
    state.active = false;
    expect(await prepare()).toBeNull();
    expect(writes).toHaveLength(0);
  });
  it("revalidates session and expiration even after lock waits", async () => {
    for (const delegated of [true, false])
      for (const patch of [{ expire: true }, { session: randomUUID() }]) {
        const { state, confirm, writes } = await setup(delegated);
        vi.mocked(holdRpoWriteAuthority).mockResolvedValue(true);
        Object.assign(state, patch);
        expect((await confirm()).status).toBe("unauthorized");
        expect(writes).toHaveLength(0);
      }
  });
  it("requires separate current overlap consent and consumes once", async () => {
    for (const delegated of [true, false]) {
      const { handle, token, state, answer, writes, confirm } =
        await setup(delegated);
      vi.mocked(holdRpoWriteAuthority).mockResolvedValue(true);
      state.conflict = 1;
      const conflict = await confirm();
      if (conflict.status !== "overlap") throw Error("Missing overlap");
      expect((await confirm()).status).toBe("invalid");
      const second = (confirmationToken: string) =>
        handle.confirmOverlapButton(token, {
          ...answer,
          confirmOverlap: true,
          confirmationToken,
        });
      state.conflict++;
      const updated = await second(conflict.confirmationToken);
      if (updated.status !== "overlap") throw Error("Changed overlap");
      expect((await second(conflict.confirmationToken)).status).toBe("invalid");
      expect(writes).toHaveLength(0);
      const results = await Promise.all([
        second(updated.confirmationToken),
        second(updated.confirmationToken),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([
        "created",
        "invalid",
      ]);
      expect((await second(updated.confirmationToken)).status).toBe("invalid");
      const receipts = writes.filter((w) =>
        w.sql.includes("_appointment_requests"),
      );
      expect(receipts).toHaveLength(1);
      expect(receipts[0].values).toContain(answer.proposalId);
    }
  });
});

describe("server-held NLU proposals", () => {
  it("accepts a button for exactly one stored proposal and drops replay", async () => {
    const { turn, offer, token, writes } = fixture();
    const first = (await offer())!,
      second = (await offer())!;
    expect(first.proposalId).not.toBe(second.proposalId);
    vi.mocked(holdRpoWriteAuthority).mockResolvedValue(true);
    const event = { action: "confirm", proposalId: first.proposalId };
    for (const input of [
      "sí",
      { ...event, fields: first.fields },
      { ...event, confirmed: true },
      { ...event, proposalId: randomUUID() },
    ]) {
      expect((await turn.click(token, input)).status).toBe("invalid");
    }
    expect(writes).toHaveLength(0);
    const pair = await Promise.all([
      turn.click(token, event),
      turn.click(token, event),
    ]);
    expect(pair.map((x) => x.status).sort()).toEqual(["created", "invalid"]);
    expect((await turn.click(token, event)).status).toBe("invalid");
    expect(
      (
        await turn.click(token, {
          action: "discard",
          proposalId: second.proposalId,
        })
      ).status,
    ).toBe("discarded");
    expect(
      writes.filter((w) => w.sql.includes("INSERT INTO timed_appointments")),
    ).toHaveLength(1);
    turn.close();
  });
  it("destroys pending and in-flight proposals on context loss", async () => {
    const { turn, offer, token, writes } = fixture();
    const first = (await offer())!;
    const event = { action: "confirm", proposalId: first.proposalId };
    const issuing = offer();
    const confirming = turn.click(token, event);
    turn.close();
    expect(await issuing).toBeNull();
    expect((await confirming).status).toBe("unavailable");
    expect((await turn.click(token, event)).status).toBe("invalid");
    expect(await offer()).toBeNull();
    expect(writes).toHaveLength(0);
  });
  it("deletes a proposal at its original deadline without requiring a new request", async () => {
    vi.useFakeTimers();
    try {
      const { turn, offer, token } = fixture();
      const view = (await offer())!;
      vi.advanceTimersByTime(300000);
      expect(
        (
          await turn.click(token, {
            action: "discard",
            proposalId: view.proposalId,
          })
        ).status,
      ).toBe("invalid");
      turn.close();
    } finally {
      vi.useRealTimers();
    }
  });
});
