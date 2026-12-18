import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, expect, it } from "vitest";
import { NluProposalTurn } from "../src/nlu-proposal-turn.js";
import { bindRunningText } from "../src/nlu-running-job.js";
import { digestOpaqueToken, generateOpaqueToken } from "../src/opaque-token.js";
import { prepareAdmittedText } from "../src/nlu-text-turn.js";
import { rotateSessionTokens } from "../src/session-refresh.js";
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
  adapter: new PrismaPg({ connectionString: url, options: "-c timezone=UTC" }),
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

const ambiguousAnswer = {
  status: "clarification_required",
  questions: ["¿A qué hora y en qué zona?"],
};
const originalInstruction = "Agenda la revisión el sábado";
const revisedInstruction = "Agenda la revisión el sábado a la una y media";
const thirtyMinutes = 30 * 60_000;

async function withContextActor(run: (actorId: string) => Promise<void>) {
  const actorId = randomUUID();
  await db.user.create({
    data: { id: actorId, calendar: { create: { id: randomUUID() } } },
  });
  try {
    await run(actorId);
  } finally {
    await db.refreshToken.deleteMany({
      where: { session: { userId: actorId } },
    });
    await db.authSession.deleteMany({ where: { userId: actorId } });
    await db.ownerAssistantLink.deleteMany({ where: { assistantId: actorId } });
    await db.calendar.deleteMany({ where: { ownerId: actorId } });
    await db.user.deleteMany({ where: { id: actorId } });
  }
}

async function contextSession(actorId: string) {
  const result = await db.$transaction((tx) =>
    issueAuthenticatedSession(tx, actorId, null, issued),
  );
  if (result.status !== "issued")
    throw new Error("Expected temporary context session");
  return result;
}

function contextJob(
  actorId: string,
  sessionId: string,
  ownerId = actorId,
  linkRevision: number | null = null,
) {
  return {
    actorId,
    ownerId,
    sessionId,
    linkRevision,
    deadline: Date.now() + 59_000,
    signal: new AbortController().signal,
    isCurrent: async () => true,
  };
}

function contextId(result: Awaited<ReturnType<typeof prepareAdmittedText>>) {
  if (
    result.status !== "clarification_required" ||
    !("continuationId" in result) ||
    typeof result.continuationId !== "string"
  )
    throw new Error("Expected an active clarification");
  return result.continuationId;
}

it("continues only the current context and expires exactly 30 minutes after a valid edit", async () => {
  await withContextActor(async (actorId) => {
    let auth = await contextSession(actorId);
    const other = await contextSession(actorId);
    let at = 0;
    const clock = () => new Date(issued.getTime() + at);
    let calls = 0;
    const infer = async () => {
      calls++;
      return ambiguousAnswer;
    };
    const prepare = (input: string, id: string | null) =>
      prepareAdmittedText(
        db,
        auth.accessToken,
        contextJob(actorId, auth.sessionId),
        input,
        [],
        infer,
        clock,
        id,
      );
    const first = contextId(await prepare(originalInstruction, null));

    const foreign = await prepareAdmittedText(
      db,
      other.accessToken,
      contextJob(actorId, other.sessionId),
      revisedInstruction,
      [],
      infer,
      clock,
      first,
    );
    expect(foreign.status).toBe("clarification_required");
    expect(foreign).not.toHaveProperty("continuationId");
    expect(calls).toBe(1);

    at = 60_000;
    const edited = contextId(await prepare(revisedInstruction, first));
    expect(edited).not.toBe(first);
    const stale = await prepare("Agenda la revisión a las 13:30", first);
    expect(stale).not.toHaveProperty("continuationId");
    expect(calls).toBe(2);

    at = thirtyMinutes;
    const rotated = await db.$transaction((tx) =>
      rotateSessionTokens(tx, auth.refreshToken, clock),
    );
    if (!rotated) throw new Error("Expected refresh of same live session");
    auth = { ...auth, ...rotated };
    const retry = await prepare(revisedInstruction, edited);
    expect(contextId(retry)).toBe(edited);
    expect(calls).toBe(2);

    at += 60_000;
    const expired = await prepare("Agenda la revisión a las 13:30", edited);
    expect(expired.status).toBe("clarification_required");
    expect(expired).not.toHaveProperty("continuationId");
    expect(calls).toBe(2);

    const fresh = contextId(await prepare(originalInstruction, null));
    expect(fresh).not.toBe(edited);
    expect(calls).toBe(3);

    at += thirtyMinutes - 1;
    const forLateTurn = await db.$transaction((tx) =>
      rotateSessionTokens(tx, auth.refreshToken, clock),
    );
    if (!forLateTurn) throw new Error("Expected same-session rotation");
    const late = await prepareAdmittedText(
      db,
      forLateTurn.accessToken,
      contextJob(actorId, auth.sessionId),
      revisedInstruction,
      [],
      async () => {
        at++;
        return ambiguousAnswer;
      },
      clock,
      fresh,
    );
    expect(late.status).toBe("clarification_required");
    expect(late).not.toHaveProperty("continuationId");
  });
});

it("does not expose context across a link revision or after a concurrent revocation", async () => {
  await withContextActor(async (actorId) => {
    const { accessToken, sessionId } = await contextSession(actorId);
    const clock = () => issued;
    const linkId = randomUUID();
    await db.ownerAssistantLink.create({
      data: {
        id: linkId,
        ownerId: owner,
        assistantId: actorId,
        status: "ACTIVE",
        revision: 1,
      },
    });
    let calls = 0;
    const infer = async () => {
      calls++;
      return ambiguousAnswer;
    };
    const prepare = (revision: number, id: string | null) =>
      prepareAdmittedText(
        db,
        accessToken,
        contextJob(actorId, sessionId, owner, revision),
        originalInstruction,
        [],
        infer,
        clock,
        id,
      );
    const previous = contextId(await prepare(1, null));
    await db.ownerAssistantLink.update({
      where: { id: linkId },
      data: { revision: { increment: 1 } },
    });
    expect(await prepare(1, previous)).toEqual({ status: "unavailable" });
    expect(await prepare(2, previous)).not.toHaveProperty("continuationId");
    expect(calls).toBe(1);

    const current = contextId(await prepare(2, null));
    const later = await prepareAdmittedText(
      db,
      accessToken,
      contextJob(actorId, sessionId, owner, 2),
      revisedInstruction,
      [],
      async () => {
        // A second dispatch cannot replace an in-flight context.
        expect(await prepare(2, null)).toEqual({ status: "unavailable" });
        await db.ownerAssistantLink.update({
          where: { id: linkId },
          data: { status: "REVOKED", revision: { increment: 1 } },
        });
        return ambiguousAnswer;
      },
      clock,
      current,
    );
    expect(later).toEqual({ status: "unavailable" });
    expect(calls).toBe(2);
    expect(await prepare(2, current)).toEqual({ status: "unavailable" });
  });
});

it("carries the same clarification across distinct admitted NLU jobs", async () => {
  await withContextActor(async (actorId) => {
    const fixtureSchema = "nlu_turn_" + actorId.replaceAll("-", "");
    const schema = Prisma.raw(fixtureSchema);
    const scoped = new PrismaClient({
      adapter: new PrismaPg({
        connectionString: url,
        options: "-c timezone=UTC -c search_path=" + fixtureSchema + ",public",
      }),
    });
    let created = false;
    try {
      await db.$executeRaw`CREATE SCHEMA ${schema}`;
      created = true;
      await db.$executeRaw`
        CREATE TABLE ${schema}.ml_jobs (LIKE public.ml_jobs INCLUDING ALL)
      `;
      await db.$executeRaw`
        CREATE TABLE ${schema}.ml_coordinator
        (LIKE public.ml_coordinator INCLUDING ALL)
      `;

      const clock = () => new Date();
      const auth = await db.$transaction((tx) =>
        issueAuthenticatedSession(tx, actorId, null, clock()),
      );
      if (auth.status !== "issued")
        throw new Error("Expected synthetic access");
      async function dispatch(
        text: string,
        continuationId: string | null,
        clarification: boolean,
      ) {
        if (auth.status !== "issued")
          throw new Error("Expected synthetic access");
        const jobId = randomUUID();
        const executionToken = generateOpaqueToken();
        const at = Date.now() - 1000;
        // Isolated fixture of a coordinator handoff. No admissions are synthesized
        // for any caller of the real binder.
        const generation = 1n;
        const admittedAt = new Date(at);
        const deadline = new Date(at + 60_000);
        await db.$transaction(async (tx) => {
          await tx.$executeRaw`
          INSERT INTO ${schema}.ml_jobs (
            id,user_id,session_id,owner_id,kind,status,admitted_at,wait_until,
            started_at,execution_until,generation,execution_digest
          ) VALUES (
            ${jobId}::uuid,${actorId}::uuid,${auth.sessionId}::uuid,${actorId}::uuid,'NLU','RUNNING',
            ${admittedAt},${deadline},${admittedAt},${deadline},${generation},${digestOpaqueToken(executionToken)}
          )
        `;
          await tx.$executeRaw`
          INSERT INTO ${schema}.ml_coordinator (singleton,generation,active_job_id)
          VALUES (TRUE,${generation},${jobId}::uuid)
        `;
        });
        try {
          const run = bindRunningText(
            scoped,
            {
              actorId,
              ownerId: actorId,
              sessionId: auth.sessionId,
              linkRevision: null,
              jobId,
              generation,
              executionToken,
              signal: new AbortController().signal,
            },
            auth.accessToken,
            text,
            [{ visibility: "PRIVATE", timeZone: "America/Guatemala" }],
            async () =>
              clarification
                ? ambiguousAnswer
                : {
                    status: "candidate",
                    candidate: { intent: "CREATE_EVENT", entities },
                  },
            clock,
            continuationId,
          );
          const result = await run();
          expect(await run()).toEqual({ status: "unavailable" });
          return result;
        } finally {
          await db.$transaction(async (tx) => {
            const cleared = await tx.$executeRaw`
            DELETE FROM ${schema}.ml_coordinator
            WHERE singleton=TRUE AND active_job_id=${jobId}::uuid AND generation=${generation}
          `;
            if (cleared !== 1)
              throw new Error("Expected the fixture's bound job");
            await tx.$executeRaw`DELETE FROM ${schema}.ml_jobs WHERE id=${jobId}::uuid`;
          });
        }
      }

      const first = contextId(await dispatch(originalInstruction, null, true));
      const second = await dispatch(text, first, false);
      if (second.status !== "review")
        throw new Error("Expected a proposal for the corrected instruction");
      try {
        expect(second.views).toHaveLength(1);
        expect(second.views[0].action).toBe("CREATE_EVENT");
        expect(
          await db.civilAppointment.count({ where: { ownerId: actorId } }),
        ).toBe(0);
      } finally {
        second.turn.close();
      }
      const consumed = await dispatch(revisedInstruction, first, true);
      expect(consumed.status).toBe("clarification_required");
      expect(consumed).not.toHaveProperty("continuationId");
    } finally {
      await scoped.$disconnect();
      if (created) {
        await db.$executeRaw`DROP TABLE IF EXISTS ${schema}.ml_coordinator`;
        await db.$executeRaw`DROP TABLE IF EXISTS ${schema}.ml_jobs`;
        await db.$executeRaw`DROP SCHEMA ${schema}`;
      }
    }
  });
});
