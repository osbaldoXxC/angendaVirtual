import type { PrismaClient } from "@prisma/client";
import type { Readable } from "node:stream";
import type { MlLocalDispatch } from "./ml-local-dispatch.js";
import type { Dispatch } from "./nlu-running-job.js";
import { bindRunningText } from "./nlu-running-job.js";
import type { TextInference } from "./nlu-python-worker.js";
import { QueryContext } from "./nlu-query-context.js";
import { NluReviewSession } from "./nlu-review-session.js";
import { authorizedScope } from "./nlu-text-turn.js";
import type { WavTranscription } from "./stt-python-worker.js";
import { createLocalVoiceAdapter } from "./voice-local-adapter.js";
import { VoiceReviewSession } from "./voice-review-session.js";

type Scope = Pick<
  Dispatch,
  "actorId" | "sessionId" | "ownerId" | "linkRevision"
>;
const unavailable = { status: "unavailable" } as const;

/** Local evaluation only. The host owns one shared dispatcher and creates one
 * session per authenticated connection and selected scope. Nothing activates
 * an endpoint, coordinator, model or transport. Expiry is fixed at creation. */
export function createLocalNluSession(deps: {
  db: PrismaClient;
  dispatcher: MlLocalDispatch;
  clock: () => Date;
  scope: Scope;
  token: string;
  expiresAt: number;
  infer: TextInference;
  transcribe: WavTranscription;
}) {
  const { db, dispatcher, clock, token, expiresAt, infer, transcribe } = deps;
  const { actorId, sessionId, ownerId, linkRevision } = deps.scope;
  const scope = { actorId, sessionId, ownerId, linkRevision };
  const lifetime = expiresAt - clock().getTime();
  if (
    !Number.isSafeInteger(expiresAt) ||
    !Number.isSafeInteger(lifetime) ||
    lifetime <= 0 ||
    lifetime > 30 * 60_000
  )
    throw new Error("Invalid local session expiry");
  const text = new NluReviewSession();
  const context = new QueryContext();
  const voice = createLocalVoiceAdapter(
    new VoiceReviewSession(db, scope, clock),
    token,
    dispatcher.voiceLease(scope, token),
    transcribe,
    infer,
  );
  const controller = new AbortController();
  let closed = false;
  const timer = setTimeout(() => close(), lifetime);
  timer.unref();
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    controller.abort();
    context.invalidate();
    text.close();
    voice.close();
  }
  async function current() {
    try {
      const live = () => {
        const now = clock().getTime();
        return !closed && Number.isSafeInteger(now) && now < expiresAt;
      };
      if (
        !live() ||
        !(await authorizedScope(db, token, scope, clock)) ||
        !live()
      ) {
        close();
        return false;
      }
      return true;
    } catch {
      close();
      return false;
    }
  }
  async function run<Input, T>(
    signal: AbortSignal,
    input: Input,
    action: (signal: AbortSignal, snapshot: Input) => Promise<T>,
  ): Promise<T | typeof unavailable> {
    if (signal.aborted) {
      close();
      return unavailable;
    }
    const abort = () => close();
    signal.addEventListener("abort", abort, { once: true });
    try {
      const snapshot = structuredClone(input);
      if (signal.aborted || !(await current())) {
        close();
        return unavailable;
      }
      const result = await action(
        AbortSignal.any([signal, controller.signal]),
        snapshot,
      );
      return !signal.aborted && (await current()) ? result : unavailable;
    } catch {
      close();
      return unavailable;
    } finally {
      signal.removeEventListener("abort", abort);
    }
  }
  function dispatchText(
    value: string,
    controls: readonly unknown[],
    signal: AbortSignal,
    predictor: TextInference,
  ) {
    return run(signal, controls, (local, snapshot) =>
      dispatcher.submit(
        scope,
        token,
        "NLU",
        local,
        async (dispatch) => ({
          status: "ok",
          value: await text.prepare(
            bindRunningText(
              db,
              dispatch,
              token,
              value,
              snapshot,
              predictor,
              clock,
            ),
          ),
        }),
        () => false,
        () => text.close(),
      ),
    );
  }
  return {
    close,
    prepareText: async (
      value: string,
      controls: readonly unknown[],
      signal: AbortSignal,
    ) => {
      const generation = context.invalidate();
      text.close();
      const result = await dispatchText(value, controls, signal, infer);
      if (!context.isCurrent(generation)) return unavailable;
      const revision =
        scope.actorId === scope.ownerId
          ? context.remember(
              generation,
              value,
              clock().getTime(),
              expiresAt,
              result,
            )
          : undefined;
      return revision ? { ...result, contextRevision: revision } : result;
    },
    answerQueryDay: async (
      revision: unknown,
      answer: unknown,
      controls: readonly unknown[],
      signal: AbortSignal,
    ) => {
      const consumed = context.consume(revision, answer, clock().getTime());
      if (!consumed) return unavailable;
      text.close();
      const onlyQuery: TextInference = async (value, job) => {
        const result = await infer(value, job);
        if (
          !result ||
          typeof result !== "object" ||
          !("status" in result) ||
          result.status !== "candidate" ||
          !("candidate" in result) ||
          !result.candidate ||
          typeof result.candidate !== "object" ||
          !("intent" in result.candidate) ||
          result.candidate.intent !== "QUERY_EVENTS"
        )
          return {
            status: "clarification_required",
            questions: [
              consumed.intent === "QUERY_EVENTS"
                ? "¿Quieres consultar las citas de tu agenda para ese día?"
                : "¿Quieres consultar tu disponibilidad para ese día?",
            ],
          };
        return result;
      };
      const result = await dispatchText(
        consumed.text,
        controls,
        signal,
        onlyQuery,
      );
      return context.isCurrent(consumed.generation) ? result : unavailable;
    },
    clickText: (event: unknown, signal: AbortSignal) => {
      context.invalidate();
      return run(signal, event, (_, snapshot) => text.click(token, snapshot));
    },
    configureVoice: (preferences: unknown, signal: AbortSignal) => {
      context.invalidate();
      return run(signal, preferences, (local, snapshot) =>
        voice.configure(snapshot, local),
      );
    },
    transcribeVoice: (
      open: () => Readable,
      revision: number,
      signal: AbortSignal,
    ) => {
      context.invalidate();
      return run(signal, revision, (local, snapshot) =>
        voice.transcribe(open, local, snapshot),
      );
    },
    prepareVoice: (
      input: { revision: number; text: unknown; controls: readonly unknown[] },
      signal: AbortSignal,
    ) => {
      context.invalidate();
      return run(signal, input, (local, snapshot) =>
        voice.prepare(snapshot, local),
      );
    },
    clickVoice: (event: unknown, signal: AbortSignal) => {
      context.invalidate();
      return run(signal, event, (local, snapshot) =>
        voice.click(snapshot, local),
      );
    },
  };
}
