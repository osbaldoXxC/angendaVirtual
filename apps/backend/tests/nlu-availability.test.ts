import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { generateOpaqueToken } from "../src/opaque-token.js";
import { readAvailability } from "../src/nlu-availability.js";

function fixture() {
  const actorId = randomUUID(),
    ownerId = randomUUID(),
    sessionId = randomUUID(),
    token = generateOpaqueToken();
  const scope = { actorId, ownerId, sessionId, linkRevision: 4 };
  const state = {
    auth: 0,
    link: 0,
    revokeSession: false,
    revokeLink: false,
    busy: true,
    rows: [
      {
        starts_at: new Date("2028-03-12T08:00:00Z"),
        ends_at: new Date("2028-03-12T09:00:00Z"),
      },
      {
        starts_at: new Date("2028-03-12T09:00:00Z"),
        ends_at: new Date("2028-03-12T10:00:00Z"),
      },
      {
        starts_at: new Date("2028-03-12T09:30:00Z"),
        ends_at: new Date("2028-03-12T11:00:00Z"),
      },
    ],
  };
  const queries: Array<{ sql: string; values: unknown[] }> = [];
  const tx = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join("?");
      queries.push({ sql, values });
      if (sql.includes("SELECT id FROM auth_sessions"))
        return [{ id: sessionId }];
      if (sql.includes("UPDATE auth_sessions")) {
        state.auth++;
        return state.revokeSession && state.auth > 1
          ? []
          : [{ id: sessionId, user_id: actorId }];
      }
      if (sql.includes("FROM owner_assistant_links")) {
        state.link++;
        return [
          {
            status: state.revokeLink && state.link > 1 ? "REVOKED" : "ACTIVE",
            revision: 4,
          },
        ];
      }
      if (sql.includes("FROM timed_appointments")) return state.rows;
      if (sql.includes("FROM civil_appointments"))
        return state.busy ? [{ busy: true }] : [];
      throw Error("Unexpected query");
    },
  };
  const db = {
    $transaction: async (
      fn: (transaction: typeof tx) => unknown,
      options: unknown,
    ) => {
      expect(options).toEqual({ isolationLevel: "RepeatableRead" });
      return fn(tx);
    },
  } as unknown as PrismaClient;
  const clock = () => new Date("2028-03-12T07:30:00Z");
  const read = (
    text: string,
    dateText: string,
    zone = "America/Los_Angeles",
    s = scope,
  ) =>
    readAvailability(
      db,
      token,
      s,
      text,
      { intent: "CHECK_AVAILABILITY", dateText },
      { timeZone: zone },
      clock,
      Date.parse("2028-03-12T07:30:00Z"),
    );
  return { scope, state, read, db, token, clock, queries };
}

describe("NLU delegated availability", () => {
  it("limits relative offsets to future dates and retains busy-only output", async () => {
    const f = fixture();
    for (const literal of [
      "ayer",
      "anteayer",
      "hace dos días",
      "dentro de un semanas",
    ]) {
      expect(
        await f.read("Consulta disponibilidad " + literal, literal),
      ).toEqual({ status: "invalid" });
    }
    expect(f.queries).toHaveLength(0);
    const view = await f.read(
      "Consulta disponibilidad dentro de tres días",
      "dentro de tres días",
    );
    expect(view).toMatchObject({
      status: "ok",
      date: "2028-03-14",
      partial: true,
    });
    expect(JSON.stringify(view)).not.toContain("title");
  });
  it("returns merged busy-only intervals, with civil occupancy and zone-bound SQL", async () => {
    const f = fixture();
    expect(
      await f.read("Consulta la disponibilidad para mañana", "mañana"),
    ).toEqual({
      status: "ok",
      date: "2028-03-12",
      timeZone: "America/Los_Angeles",
      partial: true,
      allDayBusy: true,
      intervals: [
        {
          startsAt: "2028-03-12T08:00:00.000Z",
          endsAt: "2028-03-12T11:00:00.000Z",
        },
      ],
    });
    const timed = f.queries.find((x) =>
      x.sql.includes("FROM timed_appointments"),
    )!;
    const civil = f.queries.find((x) =>
      x.sql.includes("FROM civil_appointments"),
    )!;
    for (const q of [timed, civil]) {
      expect(q.sql).toContain("owner_id=?::uuid");
      expect(q.sql).toContain("deleted_at IS NULL");
      expect(q.sql).toContain("cancelled_at IS NULL");
      expect(q.values).toContain(f.scope.ownerId);
    }
    expect(timed.sql).toContain("GREATEST");
    expect(timed.sql).toContain("LEAST");
    expect(timed.sql).toContain("AT TIME ZONE");
    expect(timed.sql).toContain("ends_at IS NOT NULL");
    expect(timed.values).toContain("2028-03-12");
    expect(timed.values).toContain("America/Los_Angeles");
    expect(civil.sql).toContain("temporal_type='ALL_DAY'");
    expect(civil.sql).toContain("busy=TRUE");
    expect(f.state.link).toBe(2);
    expect(f.state.auth).toBe(2);
  });
  it("accepts explicit dates and uses the frozen reference for relative days", async () => {
    const f = fixture();
    expect(
      await f.read(
        "Consulta disponibilidad del 29 de febrero de 2028",
        "29 de febrero de 2028",
        "UTC",
      ),
    ).toMatchObject({ status: "ok", date: "2028-02-29" });
    expect(
      await f.read(
        "¿Consulta la disponibilidad del 2028-02-29?",
        "2028-02-29",
        "UTC",
      ),
    ).toMatchObject({ status: "ok", date: "2028-02-29" });
    const g = fixture();
    expect(
      await g.read("Consulta disponibilidad PASADO  MANANA", "PASADO  MANANA"),
    ).toMatchObject({ status: "ok", date: "2028-03-13" });
  });
  it("rejects tampering, ambiguous dates, extra actions and bad controls", async () => {
    const f = fixture();
    for (const [text, date, zone] of [
      ["Consulta disponibilidad mañana y elimina una cita", "mañana", "UTC"],
      ["Consulta disponibilidad mañana", "hoy", "UTC"],
      [
        "Consulta disponibilidad 29 de febrero de 2029",
        "29 de febrero de 2029",
        "UTC",
      ],
      ["Consulta disponibilidad 3 de mayo", "3 de mayo", "UTC"],
      ["Consulta disponibilidad hoy", "hoy", "America/No_Existe"],
    ])
      expect(await f.read(text, date, zone)).toEqual({ status: "invalid" });
    expect(
      await readAvailability(
        f.db,
        f.token,
        f.scope,
        "Consulta disponibilidad hoy",
        { intent: "CHECK_AVAILABILITY", dateText: "hoy", extra: true },
        { timeZone: "UTC" },
        f.clock,
        1,
      ),
    ).toEqual({ status: "invalid" });
    expect(
      await readAvailability(
        f.db,
        f.token,
        f.scope,
        "Consulta disponibilidad hoy",
        { intent: "CHECK_AVAILABILITY", dateText: "hoy" },
        { timeZone: "UTC", extra: true },
        f.clock,
        1,
      ),
    ).toEqual({ status: "invalid" });
    expect(f.queries).toHaveLength(0);
  });
  it("never expands own or revoked delegated access", async () => {
    const own = fixture();
    expect(
      await own.read("Consulta disponibilidad hoy", "hoy", "UTC", {
        ...own.scope,
        ownerId: own.scope.actorId,
      }),
    ).toEqual({ status: "unavailable" });
    expect(own.queries).toHaveLength(0);
    for (const mode of ["revokeSession", "revokeLink"] as const) {
      const f = fixture();
      f.state[mode] = true;
      expect(await f.read("Consulta disponibilidad hoy", "hoy", "UTC")).toEqual(
        { status: "unavailable" },
      );
    }
    const f = fixture();
    expect(
      await f.read("Consulta disponibilidad hoy", "hoy", "UTC", {
        ...f.scope,
        linkRevision: 5,
      }),
    ).toEqual({ status: "unavailable" });
    expect(
      f.queries.some((q) => q.sql.includes("FROM timed_appointments")),
    ).toBe(false);
  });
  it("limits output to the first 100 intervals", async () => {
    const f = fixture();
    f.state.busy = false;
    f.state.rows = Array.from({ length: 101 }, (_, i) => ({
      starts_at: new Date(Date.UTC(2028, 2, 12, 0, i * 2)),
      ends_at: new Date(Date.UTC(2028, 2, 12, 0, i * 2 + 1)),
    }));
    const answer = await f.read("Consulta disponibilidad hoy", "hoy", "UTC");
    if (answer.status !== "ok") throw Error("Expected busy intervals");
    expect(answer.intervals).toHaveLength(100);
    expect(answer.allDayBusy).toBe(false);
    expect(answer.partial).toBe(true);
  });
});
