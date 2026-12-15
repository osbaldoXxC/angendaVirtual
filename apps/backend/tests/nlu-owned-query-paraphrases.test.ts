import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { generateOpaqueToken } from "../src/opaque-token.js";
import { readOwnedDay } from "../src/nlu-owned-day.js";

describe("owned query paraphrases", () => {
  it("revalidates the literal day and owner before querying the authenticated calendar", async () => {
    const actorId = randomUUID(),
      sessionId = randomUUID(),
      calendarId = randomUUID();
    const scope = { actorId, sessionId, ownerId: actorId };
    const tx = {
      calendar: { findUnique: async () => ({ id: calendarId }) },
      $queryRaw: async (sql: TemplateStringsArray) => {
        const text = sql.join("?");
        if (text.includes("SELECT id FROM auth_sessions"))
          return [{ id: sessionId }];
        if (text.includes("UPDATE auth_sessions"))
          return [{ id: sessionId, user_id: actorId }];
        return [];
      },
    };
    const db = {
      $transaction: async (fn: (tx: unknown) => unknown) => fn(tx),
    } as unknown as PrismaClient;
    const token = generateOpaqueToken(),
      clock = () => new Date("2028-03-12T12:00:00Z");
    const read = (text: string, dateText: string, ownerId = actorId) =>
      readOwnedDay(
        db,
        token,
        { ...scope, ownerId },
        text,
        { intent: "QUERY_EVENTS", dateText },
        { timeZone: "UTC" },
        clock,
      );
    for (const [text, day] of [
      ["¿Qué traigo agendado para mañana?", "mañana"],
      ["Por favor, muéstrame mi agenda de hoy", "hoy"],
      ["dime qué citas tengo mañana", "mañana"],
    ]) {
      expect((await read(text, day)).status).toBe("ok");
      expect(await read(text, day === "hoy" ? "mañana" : "hoy")).toEqual({
        status: "invalid",
      });
      expect(await read(text, day, randomUUID())).toEqual({
        status: "invalid",
      });
    }
    expect(
      await read("¿Qué traigo agendado el 2028-02-30?", "2028-02-30"),
    ).toEqual({ status: "invalid" });
    expect(
      await read("¿Qué traigo en la agenda de otra persona mañana?", "mañana"),
    ).toEqual({ status: "invalid" });
  });
});
