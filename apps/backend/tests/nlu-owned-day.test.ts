import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { generateOpaqueToken } from "../src/opaque-token.js";
import { readOwnedDay } from "../src/nlu-owned-day.js";

function fixture() {
  const actorId = randomUUID(),
    sessionId = randomUUID(),
    calendarId = randomUUID(),
    token = generateOpaqueToken();
  const scope = { actorId, sessionId, ownerId: actorId };
  const queries: Array<{ sql: string; values: unknown[] }> = [];
  let auth = 0,
    revoke = false;
  const tx = {
    calendar: { findUnique: async () => ({ id: calendarId }) },
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join("?");
      queries.push({ sql, values });
      if (sql.includes("SELECT id FROM auth_sessions"))
        return [{ id: sessionId }];
      if (sql.includes("UPDATE auth_sessions")) {
        auth++;
        return revoke && auth > 1 ? [] : [{ id: sessionId, user_id: actorId }];
      }
      if (sql.includes("FROM timed_appointments"))
        return [
          {
            title: "Consulta",
            starts_at: new Date("2028-03-12T16:00:00Z"),
            ends_at: null,
          },
        ];
      if (sql.includes("FROM civil_appointments"))
        return [
          {
            title: "Visita",
            temporal_type: "ALL_DAY",
            start_date: "2028-03-11",
            end_date: "2028-03-13",
          },
        ];
      throw Error("Unexpected query");
    },
  };
  const db = {
    $transaction: async (fn: (arg: typeof tx) => unknown) => fn(tx),
  } as unknown as PrismaClient;
  const clock = () => new Date("2028-03-12T07:30:00Z");
  const read = (
    text: string,
    dateText: string,
    zone = "America/Los_Angeles",
    s = scope,
  ) =>
    readOwnedDay(
      db,
      token,
      s,
      text,
      { intent: "QUERY_EVENTS", dateText },
      { timeZone: zone },
      clock,
    );
  return {
    db,
    token,
    scope,
    clock,
    read,
    queries,
    revoke: () => {
      revoke = true;
    },
  };
}

describe("owned day read", () => {
  it("revalidates exact filters and binds them as parameters to both calendar queries", async () => {
    const f = fixture();
    const title = "📅 Estudio 100%_";
    const tokens = {
      intent: "QUERY_EVENTS",
      dateText: "hoy",
      throughText: "mañana",
      titleText: title,
      priorityText: "ALTA",
    };
    const controls = { timeZone: "UTC" };
    const text = `Consulta mis citas entre hoy y mañana con el título «${title}» con prioridad ALTA`;
    const run = (command: string, prediction: unknown) =>
      readOwnedDay(
        f.db,
        f.token,
        f.scope,
        command,
        prediction,
        controls,
        f.clock,
      );
    for (const forged of [
      { ...tokens, titleText: undefined },
      { ...tokens, titleText: "Estudio" },
      { ...tokens, priorityText: "alta" },
      { ...tokens, priorityText: undefined },
      { ...tokens, ownerId: randomUUID() },
    ]) {
      expect(await run(text, forged)).toEqual({ status: "invalid" });
    }
    expect(await run(text + " y compra flores", tokens)).toEqual({
      status: "invalid",
    });
    expect(f.queries).toHaveLength(0);
    // The fixture deliberately returns unrelated appointments. Never display them.
    expect(await run(text, tokens)).toEqual({ status: "unavailable" });
    const data = f.queries.filter((q) => q.sql.includes("appointments"));
    expect(data).toHaveLength(2);
    for (const q of data) {
      expect(q.sql).toContain("title=?::text");
      expect(q.sql).toContain("priority::text=?::text");
      expect(q.sql).not.toContain(title);
      expect(q.values).toContain(title);
      expect(q.values).toContain("HIGH");
    }
    const filtered = {
      intent: "QUERY_EVENTS",
      dateText: "hoy",
      priorityText: "urgente",
    };
    expect(
      await run("¿Qué tengo hoy con prioridad urgente?", filtered),
    ).toMatchObject({ status: "ok", priority: "URGENT", partial: true });
    for (const literal of ["  Título", "Título ", "😀".repeat(129), "A; B"]) {
      expect(
        await run(`Busca mis citas tituladas «${literal}» hoy`, {
          intent: "QUERY_EVENTS",
          dateText: "hoy",
          titleText: literal,
        }),
      ).toEqual({ status: "invalid" });
    }
  });
  it("counts calendar days from one local clock and checks both relative literals", async () => {
    const f = fixture();
    for (const [date, expected] of [
      ["anteayer", "2028-03-09"],
      ["hace 2 semanas", "2028-02-26"],
      ["hace once días", "2028-02-29"],
      ["dentro de dos días", "2028-03-13"],
      ["EN UNA SEMANA", "2028-03-18"],
    ]) {
      expect(await f.read("Consulta mis citas " + date, date)).toMatchObject({
        status: "ok",
        date: expected,
      });
    }
    const query = {
      intent: "QUERY_EVENTS",
      dateText: "hace dos días",
      throughText: "dentro de una semana",
    };
    const text =
      "Consulta mis citas desde hace dos días hasta dentro de una semana";
    const zone = { timeZone: "America/Los_Angeles" };
    expect(
      await readOwnedDay(f.db, f.token, f.scope, text, query, zone, f.clock),
    ).toMatchObject({
      status: "ok",
      date: "2028-03-09",
      throughDate: "2028-03-18",
    });
    const before = f.queries.length;
    expect(
      await readOwnedDay(
        f.db,
        f.token,
        f.scope,
        text,
        { ...query, throughText: "en 1 semana" },
        zone,
        f.clock,
      ),
    ).toEqual({ status: "invalid" });
    const reverse =
      "Consulta mis citas desde dentro de una semana hasta hace dos días";
    expect(
      await readOwnedDay(
        f.db,
        f.token,
        f.scope,
        reverse,
        { ...query, dateText: query.throughText, throughText: query.dateText },
        zone,
        f.clock,
      ),
    ).toEqual({ status: "invalid" });
    for (const date of [
      "en 01 día",
      "hace 1 semanas",
      "en un semana",
      "dentro de tres días o mañana",
      "en 10000 semanas",
    ]) {
      expect(await f.read("Consulta mis citas " + date, date)).toEqual({
        status: "invalid",
      });
    }
    expect(f.queries.length).toBe(before);
  });
  it("binds both endpoints to one reference and includes the last day across DST", async () => {
    const f = fixture();
    const query = {
      intent: "QUERY_EVENTS",
      dateText: "hoy",
      throughText: "mañana",
    };
    const result = await readOwnedDay(
      f.db,
      f.token,
      f.scope,
      "¿Qué tengo entre hoy y mañana?",
      query,
      { timeZone: "America/Los_Angeles" },
      f.clock,
    );
    expect(result).toMatchObject({
      status: "ok",
      date: "2028-03-11",
      throughDate: "2028-03-12",
      partial: true,
    });
    const [timed, civil] = f.queries.filter((q) =>
      q.sql.includes("appointments"),
    );
    expect(timed.values.slice(2)).toEqual([
      null,
      null,
      null,
      null,
      "2028-03-12",
      "America/Los_Angeles",
      "2028-03-11",
      "America/Los_Angeles",
      "2028-03-11",
      "America/Los_Angeles",
    ]);
    expect(timed.sql).toContain(
      "starts_at < ((?::date + 1)::timestamp AT TIME ZONE ?",
    );
    expect(civil.values.slice(2)).toEqual([
      "2028-03-12",
      null,
      null,
      null,
      null,
      "2028-03-11",
      "2028-03-11",
    ]);
    expect(civil.sql).toContain("start_date>=?::date");
    expect(civil.sql).toContain("end_date>?::date");
  });
  it("rejects altered or inverted endpoints and forged owner scope before reading", async () => {
    const f = fixture();
    const call = (
      text: string,
      dateText: string,
      throughText: string,
      scope = f.scope,
    ) =>
      readOwnedDay(
        f.db,
        f.token,
        scope,
        text,
        { intent: "QUERY_EVENTS", dateText, throughText },
        { timeZone: "UTC" },
        f.clock,
      );
    const query = "Consulta mis citas del 2028-01-01 al 2028-01-02";
    expect(await call(query, "2028-01-01", "2028-01-03")).toEqual({
      status: "invalid",
    });
    expect(
      await call(query, "2028-01-01", "2028-01-02", {
        ...f.scope,
        ownerId: randomUUID(),
      }),
    ).toEqual({ status: "invalid" });
    expect(
      await call("Consulta mis citas de mañana a ayer", "mañana", "ayer"),
    ).toEqual({ status: "invalid" });
    expect(await call("Consulta mis citas de hoy", "hoy", "mañana")).toEqual({
      status: "invalid",
    });
    expect(await f.read(query, "2028-01-01")).toEqual({ status: "invalid" });
    expect(await call(query + " de Ana", "2028-01-01", "2028-01-02")).toEqual({
      status: "invalid",
    });
    expect(f.queries).toHaveLength(0);
  });
  it("keeps rephrased queries bound to exactly one own day", async () => {
    const f = fixture();
    for (const text of [
      "¿Qué tengo agendado para mañana?",
      "¿Tengo citas mañana?",
      "¿Qué hay en mi agenda mañana?",
      "Quiero ver mis citas de mañana",
    ]) {
      expect(await f.read(text, "mañana")).toMatchObject({
        status: "ok",
        date: "2028-03-12",
      });
    }
    const g = fixture();
    for (const text of [
      "¿Tengo citas mañana o pasado mañana?",
      "Ver mis citas de mañana por la tarde",
      "Dime qué citas tiene Juan mañana",
      "¿Qué tengo mañana? y compra flores",
    ]) {
      expect(await g.read(text, "mañana")).toEqual({ status: "invalid" });
    }
    expect(await g.read("¿Tengo citas mañana?", "hoy")).toEqual({
      status: "invalid",
    });
    expect(
      await g.read("¿Tengo citas mañana?", "mañana", "UTC", {
        ...g.scope,
        ownerId: randomUUID(),
      }),
    ).toEqual({ status: "invalid" });
    expect(g.queries).toHaveLength(0);
  });
  it("uses the caller's day and authenticated owner for timed and civil reads", async () => {
    const f = fixture();
    const result = await f.read("¿Qué tengo en mi agenda hoy?", "hoy");
    expect(result).toEqual({
      status: "ok",
      date: "2028-03-11",
      timeZone: "America/Los_Angeles",
      partial: true,
      items: [
        {
          kind: "TIMED",
          title: "Consulta",
          startsAt: "2028-03-12T16:00:00.000Z",
        },
        {
          kind: "ALL_DAY",
          title: "Visita",
          startDate: "2028-03-11",
          endDate: "2028-03-13",
        },
      ],
    });
    const data = f.queries.filter((q) => q.sql.includes("appointments"));
    expect(data).toHaveLength(2);
    for (const q of data) {
      expect(q.sql).toContain("owner_id=?::uuid");
      expect(q.sql).toContain("calendar_id=?::uuid");
      expect(q.sql).toContain("deleted_at IS NULL");
      expect(q.sql).toContain("cancelled_at IS NULL");
      expect(q.values).toContain(f.scope.actorId);
    }
    expect(data[0].sql).toContain("AT TIME ZONE");
    expect(data[0].values).toContain("America/Los_Angeles");
    expect(data[1].sql).toContain("end_date>?");
  });
  it("validates the whole original utterance, candidate and explicit zone before querying", async () => {
    const f = fixture();
    expect(await f.read("¿Qué tengo hoy? y borra todo", "hoy")).toEqual({
      status: "invalid",
    });
    expect(await f.read("¿Qué tengo mañana?", "hoy")).toEqual({
      status: "invalid",
    });
    expect(
      await f.read("Consulta mis citas del 2028-02-30", "2028-02-30"),
    ).toEqual({ status: "invalid" });
    expect(await f.read("Consulta mis citas de hoy", "hoy", "+01:00")).toEqual({
      status: "invalid",
    });
    expect(
      await f.read("Consulta mis citas de hoy", "hoy", "America/No_Existe"),
    ).toEqual({ status: "invalid" });
    expect(
      await f.read("Consulta mis citas de hoy", "hoy", "UTC", {
        ...f.scope,
        ownerId: randomUUID(),
      }),
    ).toEqual({ status: "invalid" });
    expect(
      await readOwnedDay(
        f.db,
        f.token,
        f.scope,
        "¿Qué tengo hoy?",
        { intent: "QUERY_EVENTS", dateText: "hoy", extra: true },
        { timeZone: "UTC" },
        f.clock,
      ),
    ).toEqual({ status: "invalid" });
    expect(f.queries).toHaveLength(0);
  });
  it("accepts the supported forms and computes civil offsets across DST", async () => {
    for (const [text, day, date] of [
      ["Que citas tengo el manana?", "manana", "2028-03-12"],
      ["Muéstrame mi agenda para pasado mañana", "pasado mañana", "2028-03-13"],
      ["Consulta mis citas del ayer", "ayer", "2028-03-10"],
      ["¿Qué tengo el 2028-03-12?", "2028-03-12", "2028-03-12"],
    ]) {
      const f = fixture();
      expect(await f.read(text, day)).toMatchObject({ status: "ok", date });
    }
  });
  it("accepts explicit Spanish dates only when the literal date is valid", async () => {
    for (const [text, literal, date] of [
      [
        "¿Qué citas tengo el 29 de febrero de 2028?",
        "29 de febrero de 2028",
        "2028-02-29",
      ],
      [
        "Consulta mis citas del 3 de mayo de 2029",
        "3 de mayo de 2029",
        "2029-05-03",
      ],
    ]) {
      const f = fixture();
      expect(await f.read(text, literal)).toMatchObject({ status: "ok", date });
      expect(
        f.queries
          .filter((q) => q.sql.includes("appointments"))
          .every((q) => q.values.includes(date)),
      ).toBe(true);
    }
    const f = fixture();
    expect(
      await f.read(
        "¿Qué citas tengo el 29 de febrero de 2029?",
        "29 de febrero de 2029",
      ),
    ).toEqual({ status: "invalid" });
    expect(
      await f.read(
        "Consulta mis citas del 31 de abril de 2029",
        "31 de abril de 2029",
      ),
    ).toEqual({ status: "invalid" });
    expect(
      await f.read("Consulta mis citas del 3 de mayo", "3 de mayo"),
    ).toEqual({ status: "invalid" });
    expect(
      await f.read(
        "Consulta mis citas del 3 de mayo de 2029 por favor",
        "3 de mayo de 2029",
      ),
    ).toEqual({ status: "invalid" });
    expect(
      await f.read(
        "Consulta mis citas del 3 de mayo de 2029",
        "03 de mayo de 2029",
      ),
    ).toEqual({ status: "invalid" });
    expect(f.queries).toHaveLength(0);
  });
  it("drops results if the session is revoked during the read", async () => {
    const f = fixture();
    f.revoke();
    expect(await f.read("¿Qué tengo hoy?", "hoy")).toEqual({
      status: "unavailable",
    });
  });
});
