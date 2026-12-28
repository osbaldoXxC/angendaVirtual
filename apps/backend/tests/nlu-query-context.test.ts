import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { expect, it, vi } from "vitest";
import { MlLocalDispatch } from "../src/ml-local-dispatch.js";
import { createLocalNluSession } from "../src/nlu-local-session.js";
import { generateOpaqueToken } from "../src/opaque-token.js";
import { QueryContext } from "../src/nlu-query-context.js";

const signal = () => new AbortController().signal;
const options = [{ timeZone: "UTC" }];
const clarification = {
  status: "clarification_required",
  questions: ["¿Qué día quieres consultar?"],
};
function fixture() {
  const actorId = randomUUID(),
    sessionId = randomUUID(),
    token = generateOpaqueToken();
  const scope = { actorId, ownerId: actorId, sessionId, linkRevision: null };
  const state = { now: Date.now(), reads: 0 };
  const clock = () => new Date(state.now);
  const tx = {
    calendar: { findUnique: async () => ({ id: randomUUID() }) },
    $queryRaw: async (parts: TemplateStringsArray) => {
      const sql = parts.join("?");
      if (sql.includes("SELECT id FROM auth_sessions"))
        return [{ id: sessionId }];
      if (sql.includes("UPDATE auth_sessions"))
        return [{ id: sessionId, user_id: actorId }];
      if (sql.includes("appointments")) {
        state.reads++;
        return [];
      }
      throw Error("Unexpected query");
    },
  };
  const db = {
    $transaction: (fn: (tx: unknown) => unknown) => fn(tx),
    $queryRaw: async () => [
      { execution_until_ms: BigInt(Date.now() + 50_000) },
    ],
  } as unknown as PrismaClient;
  // A fixed deadline is required by the coordinator fencing check.
  const deadline = new Date(Date.now() + 50_000);
  (db as unknown as { $queryRaw: () => Promise<unknown> }).$queryRaw =
    async () => [{ execution_until_ms: BigInt(deadline.getTime()) }];
  const acquire = vi.fn(async (_kind, selected, local) => ({
    ...selected,
    jobId: randomUUID(),
    generation: 1n,
    executionToken: generateOpaqueToken(),
    signal: local,
  }));
  const dispatcher = new MlLocalDispatch(
    db,
    { acquire, finish: async () => true },
    clock,
  );
  const infer = vi.fn(async (text: string) =>
    text === "Consulta mis citas" || text === "¿Estoy libre?"
      ? text === "¿Estoy libre?"
        ? {
            status: "clarification_required",
            questions: [
              "¿De qué día quieres ver tus citas para revisar tu disponibilidad?",
            ],
          }
        : clarification
      : {
          status: "candidate",
          candidate: { intent: "QUERY_EVENTS", dateText: "mañana" },
        },
  );
  const session = createLocalNluSession({
    db,
    dispatcher,
    clock,
    scope,
    token,
    expiresAt: state.now + 30 * 60_000,
    infer,
    transcribe: async () => ({ status: "unavailable" }),
  });
  return { session, state, infer, acquire };
}

it("offers own appointments when availability lacks a day and consumes the answer once", async () => {
  const f = fixture();
  try {
    const first = await f.session.prepareText(
      "¿Estoy libre?",
      options,
      signal(),
    );
    if (!("contextRevision" in first)) throw Error("Missing context");
    expect(first).toMatchObject({
      questions: [
        "¿De qué día quieres ver tus citas para revisar tu disponibilidad?",
      ],
    });
    expect(
      await f.session.answerQueryDay(
        first.contextRevision,
        "mañana",
        options,
        signal(),
      ),
    ).toMatchObject({ status: "review", views: [], answers: [{ items: [] }] });
    expect(f.infer).toHaveBeenLastCalledWith(
      "Consulta mis citas mañana",
      expect.anything(),
    );
    expect(f.state.reads).toBe(2);
    expect(
      await f.session.answerQueryDay(
        first.contextRevision,
        "mañana",
        options,
        signal(),
      ),
    ).toEqual({ status: "unavailable" });
  } finally {
    f.session.close();
  }
});

it("does not retain delegated or ambiguous availability requests", () => {
  const c = new QueryContext(),
    g = c.invalidate();
  const prompt = {
    status: "clarification_required",
    questions: [
      "¿De qué día quieres ver tus citas para revisar tu disponibilidad?",
    ],
  };
  for (const value of [
    "¿Está Ana libre?",
    "¿Estoy libre en la agenda de Ana?",
    "¿Estoy libre y cancela?",
  ])
    expect(c.remember(g, value, 1, 100, prompt)).toBeUndefined();
});

it("revalidates the completed turn and consumes its opaque revision once", async () => {
  const f = fixture();
  try {
    const first = await f.session.prepareText(
      "Consulta mis citas",
      options,
      signal(),
    );
    if (!("contextRevision" in first)) throw Error("Missing context");
    const result = await f.session.answerQueryDay(
      first.contextRevision,
      "mañana",
      options,
      signal(),
    );
    expect(result).toMatchObject({
      status: "review",
      answers: [{ date: expect.any(String), items: [] }],
    });
    expect(f.infer).toHaveBeenLastCalledWith(
      "Consulta mis citas mañana",
      expect.anything(),
    );
    expect(f.state.reads).toBe(2);
    expect(
      await f.session.answerQueryDay(
        first.contextRevision,
        "mañana",
        options,
        signal(),
      ),
    ).toEqual({ status: "unavailable" });
  } finally {
    f.session.close();
  }
});

it("rejects invalid, expired, cross-instance and superseded context", async () => {
  const f = fixture(),
    other = fixture();
  try {
    let initial = await f.session.prepareText(
      "Consulta mis citas",
      options,
      signal(),
    );
    if (!("contextRevision" in initial)) throw Error("Missing context");
    expect(
      await other.session.answerQueryDay(
        initial.contextRevision,
        "mañana",
        options,
        signal(),
      ),
    ).toEqual({ status: "unavailable" });
    expect(
      await f.session.answerQueryDay(
        initial.contextRevision,
        "mañana y cancela",
        options,
        signal(),
      ),
    ).toEqual({ status: "unavailable" });
    expect(
      await f.session.answerQueryDay(
        initial.contextRevision,
        "mañana",
        options,
        signal(),
      ),
    ).toEqual({ status: "unavailable" });
    initial = await f.session.prepareText(
      "Consulta mis citas",
      options,
      signal(),
    );
    if (!("contextRevision" in initial)) throw Error("Missing context");
    await f.session.prepareText("Otra cosa", options, signal());
    expect(
      await f.session.answerQueryDay(
        initial.contextRevision,
        "mañana",
        options,
        signal(),
      ),
    ).toEqual({ status: "unavailable" });
    expect(f.state.reads).toBe(0);
  } finally {
    f.session.close();
    other.session.close();
  }
  const c = new QueryContext();
  const g = c.invalidate(),
    rev = c.remember(g, "Consulta mis citas", 1, 1_800_002, clarification);
  expect(c.consume(rev, "mañana", 1_800_001)).toBeUndefined();
});

it("never uses a non-query model candidate for contextual execution", async () => {
  const f = fixture();
  try {
    const first = await f.session.prepareText(
      "Consulta mis citas",
      options,
      signal(),
    );
    if (!("contextRevision" in first)) throw Error("Missing context");
    f.infer.mockResolvedValueOnce({
      status: "candidate",
      candidate: { intent: "CREATE_EVENT", entities: [] },
    } as never);
    expect(
      await f.session.answerQueryDay(
        first.contextRevision,
        "mañana",
        options,
        signal(),
      ),
    ).toMatchObject({ status: "clarification_required" });
    expect(f.state.reads).toBe(0);
  } finally {
    f.session.close();
  }
});

it("ignores a stale revision without consuming the current clarification", async () => {
  const f = fixture();
  try {
    const old = await f.session.prepareText(
      "Consulta mis citas",
      options,
      signal(),
    );
    const current = await f.session.prepareText(
      "Consulta mis citas",
      options,
      signal(),
    );
    if (!("contextRevision" in old) || !("contextRevision" in current))
      throw Error("Missing context");
    expect(
      await f.session.answerQueryDay(
        old.contextRevision,
        "mañana",
        options,
        signal(),
      ),
    ).toEqual({ status: "unavailable" });
    expect(
      await f.session.answerQueryDay(
        current.contextRevision,
        "mañana",
        options,
        signal(),
      ),
    ).toMatchObject({ status: "review" });
  } finally {
    f.session.close();
  }
});

it("discards a late clarification after a newer text starts", async () => {
  const f = fixture();
  let started!: () => void, release!: () => void;
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  f.infer.mockImplementationOnce(async () => {
    started();
    await wait;
    return clarification;
  });
  try {
    const old = f.session.prepareText("Consulta mis citas", options, signal());
    await ready;
    const next = f.session.prepareText("Consulta mis citas", options, signal());
    release();
    expect(await old).toEqual({ status: "unavailable" });
    expect(await next).toHaveProperty("contextRevision");
  } finally {
    release();
    f.session.close();
  }
});

it("invalidates pending context on voice use and session closure", async () => {
  const f = fixture();
  const first = await f.session.prepareText(
    "Consulta mis citas",
    options,
    signal(),
  );
  if (!("contextRevision" in first)) throw Error("Missing context");
  await f.session.configureVoice({}, signal());
  expect(
    await f.session.answerQueryDay(
      first.contextRevision,
      "mañana",
      options,
      signal(),
    ),
  ).toEqual({ status: "unavailable" });
  const second = await f.session.prepareText(
    "Consulta mis citas",
    options,
    signal(),
  );
  if (!("contextRevision" in second)) throw Error("Missing context");
  f.session.close();
  expect(
    await f.session.answerQueryDay(
      second.contextRevision,
      "mañana",
      options,
      signal(),
    ),
  ).toEqual({ status: "unavailable" });
  expect(f.state.reads).toBe(0);
});
