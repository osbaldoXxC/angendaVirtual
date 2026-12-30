import { expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import type { PrismaClient } from "@prisma/client";
import {
  MlLocalDispatch,
  type LocalLeaseCoordinator,
} from "../src/ml-local-dispatch.js";
import { createLocalNluSession } from "../src/nlu-local-session.js";
import type { TextInference } from "../src/nlu-python-worker.js";
import { generateOpaqueToken } from "../src/opaque-token.js";

const privacy = {
  microphone: true,
  notices: false,
  name: false,
  case: false,
  address: false,
  time: false,
  reason: false,
  rate: 1,
};
const options = { timeZone: "America/Guatemala", visibility: "PRIVATE" };
const signal = () => new AbortController().signal;
function fixture() {
  const scope = {
    actorId: randomUUID(),
    sessionId: randomUUID(),
    ownerId: "",
    linkRevision: null,
  };
  scope.ownerId = scope.actorId;
  const token = generateOpaqueToken();
  const state = {
    valid: true,
    now: Date.now(),
    deadline: Date.now() + 59_000,
    writes: 0,
  };
  const clock = () => new Date(state.now);
  const tx = {
    async $queryRaw(strings: TemplateStringsArray) {
      const sql = strings.join("?");
      if (sql.includes("FROM auth_sessions"))
        return state.valid ? [{ id: scope.sessionId }] : [];
      if (sql.includes("UPDATE auth_sessions"))
        return state.valid
          ? [{ id: scope.sessionId, user_id: scope.actorId }]
          : [];
      throw Error("Unexpected query");
    },
    async $executeRaw() {
      state.writes++;
      return 1;
    },
  };
  const db = {
    $transaction: (fn: (arg: typeof tx) => unknown) => fn(tx),
    $queryRaw: async () =>
      state.valid ? [{ execution_until_ms: BigInt(state.deadline) }] : [],
  } as unknown as PrismaClient;
  const acquire = vi.fn<LocalLeaseCoordinator["acquire"]>(
    async (_kind, selected, local) => ({
      ...selected,
      jobId: randomUUID(),
      generation: 1n,
      executionToken: generateOpaqueToken(),
      signal: local,
    }),
  );
  const finish = vi.fn(async () => true);
  const dispatcher = new MlLocalDispatch(db, { acquire, finish }, clock);
  const infer = vi.fn<TextInference>(async () => ({
    status: "clarification_required",
    questions: ["¿Cuál cita?"],
  }));
  const transcribe = vi.fn(async () => ({
    status: "review_required",
    text: "Cita incorrecta",
  }));
  const deps = {
    db,
    dispatcher,
    clock,
    scope,
    token,
    expiresAt: state.now + 30_000,
    infer,
    transcribe,
  };
  return { state, scope, acquire, finish, infer, transcribe, deps };
}

it("connects the shared dispatcher to text and reviewed voice with separate leases", async () => {
  const f = fixture();
  const session = createLocalNluSession(f.deps);
  try {
    expect(
      await session.prepareText("Una cita", [options], signal()),
    ).toMatchObject({ status: "clarification_required" });
    const configured = await session.configureVoice(privacy, signal());
    if (configured.status !== "configured") throw Error("Privacy unavailable");
    const stream = Readable.from([Buffer.from([1])]);
    const transcript = await session.transcribeVoice(
      () => stream,
      configured.revision,
      signal(),
    );
    if (transcript.status !== "review_required")
      throw Error("Transcript unavailable");
    expect(
      await session.prepareVoice(
        {
          revision: transcript.revision,
          text: "Cita corregida",
          controls: [options],
        },
        signal(),
      ),
    ).toMatchObject({ status: "clarification_required" });
    expect(f.infer).toHaveBeenCalledTimes(2);
    expect(f.acquire.mock.calls.map((call) => call[0])).toEqual([
      "NLU",
      "STT",
      "NLU",
    ]);
    expect(f.finish).toHaveBeenCalledTimes(3);
    expect(f.state.writes).toBe(0);
  } finally {
    session.close();
  }
});

it("invalidates a session on revocation or expiry and never acquires again", async () => {
  const f = fixture(),
    session = createLocalNluSession(f.deps);
  f.state.valid = false;
  expect(await session.prepareText("Una cita", [], signal())).toEqual({
    status: "unavailable",
  });
  f.state.valid = true;
  expect(await session.configureVoice(privacy, signal())).toEqual({
    status: "unavailable",
  });
  expect(f.acquire).not.toHaveBeenCalled();
  const next = createLocalNluSession(f.deps);
  f.state.now = f.deps.expiresAt;
  expect(await next.clickText({}, signal())).toEqual({ status: "unavailable" });
  expect(await next.clickVoice({}, signal())).toEqual({
    status: "unavailable",
  });
  expect(() => createLocalNluSession(f.deps)).toThrow(
    "Invalid local session expiry",
  );
});

it("cancels a running inference and drops its late result", async () => {
  const f = fixture();
  let started!: () => void, release!: () => void;
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const infer = vi.fn(async () => {
    started();
    await gate;
    return { status: "clarification_required", questions: ["¿Cuál cita?"] };
  });
  const session = createLocalNluSession({ ...f.deps, infer });
  const controller = new AbortController();
  const result = session.prepareText("Una cita", [], controller.signal);
  await ready;
  controller.abort();
  release();
  expect(await result).toEqual({ status: "unavailable" });
  expect(f.finish).toHaveBeenCalledOnce();
  expect(await session.prepareText("Otra cita", [], signal())).toEqual({
    status: "unavailable",
  });
  expect(f.state.writes).toBe(0);
});

it("rejects a lease for another scope and releases it", async () => {
  const f = fixture();
  f.acquire.mockImplementation(async (_kind, scope, local) => ({
    ...scope,
    ownerId: randomUUID(),
    jobId: randomUUID(),
    generation: 1n,
    executionToken: generateOpaqueToken(),
    signal: local,
  }));
  const session = createLocalNluSession(f.deps);
  try {
    expect(await session.prepareText("Una cita", [], signal())).toEqual({
      status: "unavailable",
    });
    expect(f.infer).not.toHaveBeenCalled();
    expect(f.finish).toHaveBeenCalledOnce();
  } finally {
    session.close();
  }
});

it("drops an in-flight result when authorization is revoked", async () => {
  const f = fixture();
  let started!: () => void, release!: () => void;
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const infer = vi.fn(async () => {
    started();
    await gate;
    return { status: "clarification_required", questions: ["¿Cuál cita?"] };
  });
  const session = createLocalNluSession({ ...f.deps, infer });
  const result = session.prepareText("Una cita", [], signal());
  await ready;
  f.state.valid = false;
  release();
  expect(await result).toEqual({ status: "unavailable" });
  expect(f.finish).toHaveBeenCalledOnce();
  expect(f.state.writes).toBe(0);
  session.close();
});

it("uses the submitted text controls snapshot while acquire is pending", async () => {
  const f = fixture();
  let acquired!: () => void;
  let continueAcquire!: () => void;
  const started = new Promise<void>((resolve) => {
    acquired = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    continueAcquire = resolve;
  });
  f.acquire.mockImplementation(async (_kind, scope, local) => {
    acquired();
    await gate;
    return {
      ...scope,
      jobId: randomUUID(),
      generation: 1n,
      executionToken: generateOpaqueToken(),
      signal: local,
    };
  });
  f.infer.mockResolvedValue({
    status: "candidate",
    candidate: { intent: "CREATE_EVENT", entities: [] },
  });
  const controls = [{ ...options, priority: "LOW" }];
  const session = createLocalNluSession(f.deps);
  try {
    const result = session.prepareText(
      "Una cita con prioridad alta",
      controls,
      signal(),
    );
    await started;
    controls[0].priority = "HIGH";
    continueAcquire();
    expect(await result).toMatchObject({
      status: "clarification_required",
      questions: [
        "La prioridad elegida y la indicada en la instrucción difieren. ¿Cuál quieres usar?",
      ],
    });
  } finally {
    session.close();
  }
});

it("snapshots voice review input before awaiting its NLU lease", async () => {
  const f = fixture();
  const session = createLocalNluSession(f.deps);
  const configured = await session.configureVoice(privacy, signal());
  if (configured.status !== "configured") throw Error("Privacy unavailable");
  const transcript = await session.transcribeVoice(
    () => Readable.from([Buffer.from([1])]),
    configured.revision,
    signal(),
  );
  if (transcript.status !== "review_required")
    throw Error("Transcript unavailable");
  let acquired!: () => void;
  let continueAcquire!: () => void;
  const started = new Promise<void>((resolve) => {
    acquired = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    continueAcquire = resolve;
  });
  f.acquire.mockImplementation(async (_kind, scope, local) => {
    acquired();
    await gate;
    return {
      ...scope,
      jobId: randomUUID(),
      generation: 1n,
      executionToken: generateOpaqueToken(),
      signal: local,
    };
  });
  const input = {
    revision: transcript.revision,
    text: "Cita corregida",
    controls: [options],
  };
  const result = session.prepareVoice(input, signal());
  await started;
  input.text = "Texto cambiado durante acquire";
  continueAcquire();
  await result;
  session.close();
  expect(f.infer).toHaveBeenCalledWith("Cita corregida", expect.anything());
});

it("captures voice preferences before awaiting authorization", async () => {
  const f = fixture();
  const session = createLocalNluSession(f.deps);
  const preferences = { ...privacy };
  try {
    const result = session.configureVoice(preferences, signal());
    preferences.microphone = false;
    expect(await result).toMatchObject({ status: "configured" });
  } finally {
    session.close();
  }
});

it("rejects controls that cannot be copied before acquiring a lease", async () => {
  const f = fixture();
  const session = createLocalNluSession(f.deps);
  try {
    expect(
      await session.prepareText(
        "Una cita",
        [{ ...options, extra: () => {} }],
        signal(),
      ),
    ).toEqual({ status: "unavailable" });
    expect(f.acquire).not.toHaveBeenCalled();
    expect(f.infer).not.toHaveBeenCalled();
  } finally {
    session.close();
  }
});

it("does not let a retained voice proposal click after session close", async () => {
  const f = fixture();
  const session = createLocalNluSession(f.deps);
  const configured = await session.configureVoice(privacy, signal());
  if (configured.status !== "configured") throw Error("Privacy unavailable");
  const transcript = await session.transcribeVoice(
    () => Readable.from([Buffer.from([1])]),
    configured.revision,
    signal(),
  );
  if (transcript.status !== "review_required")
    throw Error("Transcript unavailable");
  await session.prepareVoice(
    {
      revision: transcript.revision,
      text: "Cita corregida",
      controls: [options],
    },
    signal(),
  );
  session.close();
  expect(await session.clickVoice({ token: "retained" }, signal())).toEqual({
    status: "unavailable",
  });
});
