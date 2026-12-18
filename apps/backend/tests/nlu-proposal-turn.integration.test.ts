import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, expect, it } from "vitest";
import { NluProposalTurn } from "../src/nlu-proposal-turn.js";
import { prepareAdmittedText } from "../src/nlu-text-turn.js";
import {
  issueAuthenticatedSession,
  revokeOwnedSession,
} from "../src/session-tokens.js";

const url = process.env.DATABASE_URL;
if (
  !url ||
  process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1" ||
  new URL(url).hostname !== "127.0.0.1" ||
  new URL(url).pathname !== "/agenda_test"
) {
  throw new Error(
    "Requires isolated local agenda_test and synthetic database consent",
  );
}
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const owner = randomUUID();
const issued = new Date("2026-12-17T12:00:00Z");
const text =
  "Agenda «Reunión» el 2028-02-29 todo el día para revisar en oficina modalidad virtual";
const entities = Object.entries({
  EVENT_TITLE: "Reunión",
  DATE: "2028-02-29",
  EVENT_TYPE: "todo el día",
  REASON: "revisar",
  LOCATION: "oficina",
  MODALITY: "virtual",
}).map(([label, value]) => {
  const start = text.indexOf(value);
  return { label, value, start, end: start + value.length };
});

beforeAll(async () => {
  await db.user.create({
    data: { id: owner, calendar: { create: { id: randomUUID() } } },
  });
});
afterAll(async () => {
  try {
    await db.refreshToken.deleteMany({ where: { session: { userId: owner } } });
    await db.authSession.deleteMany({ where: { userId: owner } });
    await db.calendar.deleteMany({ where: { ownerId: owner } });
    await db.user.deleteMany({ where: { id: owner } });
  } finally {
    await db.$disconnect();
  }
});
async function session() {
  const s = await db.$transaction((tx) =>
    issueAuthenticatedSession(tx, owner, null, issued),
  );
  if (s.status !== "issued") throw new Error("Synthetic session required");
  return s;
}
async function scenario() {
  const { accessToken, sessionId } = await session();
  let time = issued.getTime();
  const turn = new NluProposalTurn(db, () => new Date(time));
  const offer = () =>
    turn.creation(
      accessToken,
      owner,
      text,
      { intent: "CREATE_EVENT", entities },
      { visibility: "PRIVATE", timeZone: "America/Guatemala" },
    );
  const view = await offer();
  if (!view) throw new Error("Expected civil proposal");
  return {
    turn,
    offer,
    accessToken,
    sessionId,
    view,
    button: { action: "confirm", proposalId: view.proposalId },
    at: (ms: number) => {
      time = issued.getTime() + ms;
    },
  };
}

it.each(["revocation", "different session"])(
  "discards sibling proposals after %s",
  async (kind) => {
    const { turn, offer, sessionId, accessToken, button } = await scenario();
    try {
      const sibling = await offer();
      if (!sibling) throw new Error("Expected second proposal");
      let token = accessToken;
      if (kind === "revocation") {
        expect(
          await db.$transaction((tx) =>
            revokeOwnedSession(tx, owner, sessionId, issued),
          ),
        ).toBe(true);
      } else token = (await session()).accessToken;
      expect(await turn.click(token, button)).toEqual({
        status: "unauthorized",
      });
      expect(
        await turn.click(accessToken, {
          action: "discard",
          proposalId: sibling.proposalId,
        }),
      ).toEqual({ status: "invalid" });
      expect(await offer()).toBeNull();
    } finally {
      turn.close();
    }
  },
);

it("does not renew a five-minute proposal on rejected input, concurrent clicks or RPO denial", async () => {
  const { turn, at, accessToken, button, view } = await scenario();
  try {
    expect(view.expiresAt).toBe(issued.getTime() + 300000);
    for (const action of [
      "sí",
      { ...button, fields: view.fields },
      { ...button, confirmed: true },
    ]) {
      expect(await turn.click(accessToken, action)).toEqual({
        status: "invalid",
      });
    }
    at(299999);
    const pair = await Promise.all([
      turn.click(accessToken, button),
      turn.click(accessToken, button),
    ]);
    expect(pair.map((r) => r.status).sort()).toEqual([
      "invalid",
      "unavailable",
    ]);
    at(300000);
    expect(await turn.click(accessToken, button)).toEqual({
      status: "invalid",
    });
    at(100);
    expect(await turn.click(accessToken, button)).toEqual({
      status: "invalid",
    });
    expect(await db.civilAppointment.count({ where: { ownerId: owner } })).toBe(
      0,
    );
  } finally {
    turn.close();
  }
});

it("revalidates the deadline if the clock advances during authentication", async () => {
  const { turn, at, accessToken, button } = await scenario();
  try {
    at(299999);
    const confirming = turn.click(accessToken, button);
    at(300000);
    expect(await confirming).toEqual({ status: "unauthorized" });
    expect(await turn.click(accessToken, button)).toEqual({
      status: "invalid",
    });
    expect(await db.civilAppointment.count({ where: { ownerId: owner } })).toBe(
      0,
    );
  } finally {
    turn.close();
  }
});

it("rejects a backwards clock after a retry even if still inside the nominal window", async () => {
  const { turn, at, accessToken, button } = await scenario();
  try {
    at(150000);
    expect(await turn.click(accessToken, button)).toEqual({
      status: "unavailable",
    });
    at(149999);
    expect(await turn.click(accessToken, button)).toEqual({
      status: "invalid",
    });
    at(151000);
    expect(await turn.click(accessToken, button)).toEqual({
      status: "invalid",
    });
  } finally {
    turn.close();
  }
});

it("returns a temporal clarification only for the live account and session", async () => {
  const actorId = randomUUID();
  await db.user.create({
    data: { id: actorId, calendar: { create: { id: randomUUID() } } },
  });
  try {
    const issuedSession = await db.$transaction((tx) =>
      issueAuthenticatedSession(tx, actorId, null, issued),
    );
    if (issuedSession.status !== "issued")
      throw new Error("Synthetic session required");
    const { accessToken, sessionId } = issuedSession;
    const clock = () => issued;
    const job = {
      actorId,
      ownerId: actorId,
      sessionId,
      linkRevision: null,
      deadline: Date.now() + 60000,
      signal: new AbortController().signal,
      isCurrent: async () => true,
    };
    const utterance = "Agenda una revisión el sábado a la una y media";
    const clarification = {
      status: "clarification_required",
      questions: ["¿A la una y media de la mañana o de la tarde?"],
    };
    let calls = 0;
    const infer = async () => {
      calls++;
      return clarification;
    };
    for (const foreign of [
      { ...job, actorId: owner },
      { ...job, sessionId: randomUUID() },
      { ...job, ownerId: owner, linkRevision: 1 },
    ]) {
      expect(
        await prepareAdmittedText(
          db,
          accessToken,
          foreign,
          utterance,
          [],
          infer,
          clock,
        ),
      ).toEqual({ status: "unavailable" });
    }
    expect(calls).toBe(0);
    expect(
      await prepareAdmittedText(
        db,
        accessToken,
        job,
        utterance,
        [],
        infer,
        clock,
      ),
    ).toEqual(clarification);
    expect(calls).toBe(1);
    expect(
      await prepareAdmittedText(
        db,
        accessToken,
        job,
        utterance,
        [],
        async () => {
          expect(
            await db.$transaction((tx) =>
              revokeOwnedSession(tx, actorId, sessionId, issued),
            ),
          ).toBe(true);
          return clarification;
        },
        clock,
      ),
    ).toEqual({ status: "unavailable" });
    expect(
      await db.civilAppointment.count({ where: { ownerId: actorId } }),
    ).toBe(0);
    expect(
      await db.timedAppointment.count({ where: { ownerId: actorId } }),
    ).toBe(0);
  } finally {
    await db.refreshToken.deleteMany({
      where: { session: { userId: actorId } },
    });
    await db.authSession.deleteMany({ where: { userId: actorId } });
    await db.calendar.deleteMany({ where: { ownerId: actorId } });
    await db.user.deleteMany({ where: { id: actorId } });
  }
});
