import type { Readable } from "node:stream";
import type { Dispatch } from "./nlu-running-job.js";
import type { TextInference } from "./nlu-python-worker.js";
import type { WavTranscription } from "./stt-python-worker.js";
import { VoiceReviewSession } from "./voice-review-session.js";

const unavailable = { status: "unavailable" } as const;

/** The host supplies a distinct, already fenced lease for each operation.
 * Audio remains unopened until VoiceReviewSession verifies the STT lease and
 * grant; no audio or transcript is retained by this adapter. The lease calls
 * dispose when it discards an execution result. */
export type VoiceLease = <T>(
  kind: "STT" | "NLU",
  signal: AbortSignal,
  execute: (dispatch: Dispatch) => Promise<T>,
  dispose?: (value: T) => void,
) => Promise<T | typeof unavailable>;

export function createLocalVoiceAdapter(
  session: VoiceReviewSession,
  token: string,
  lease: VoiceLease,
  transcribe: WavTranscription,
  infer: TextInference,
) {
  let generation = 0;
  const active = new Set<AbortController>();
  function close() {
    generation++;
    for (const controller of active) controller.abort();
    active.clear();
    session.close();
  }
  async function run<T>(
    signal: AbortSignal,
    action: (signal: AbortSignal) => Promise<T>,
  ) {
    if (signal.aborted) return unavailable;
    const revision = generation,
      controller = new AbortController();
    active.add(controller);
    const abort = () => {
      controller.abort();
      session.close();
    };
    signal.addEventListener("abort", abort, { once: true });
    try {
      if (signal.aborted) {
        abort();
        return unavailable;
      }
      const result = await action(controller.signal);
      return revision === generation && !controller.signal.aborted
        ? result
        : unavailable;
    } catch {
      return unavailable;
    } finally {
      signal.removeEventListener("abort", abort);
      active.delete(controller);
    }
  }
  return {
    close,
    configure: (preferences: unknown, signal: AbortSignal) =>
      run(signal, () => session.configure(token, preferences)),
    transcribe: (
      open: () => Readable,
      signal: AbortSignal,
      privacyRevision: number,
    ) =>
      run(signal, (local) =>
        lease(
          "STT",
          local,
          (dispatch) =>
            session.transcribe(
              {
                ...dispatch,
                signal: AbortSignal.any([dispatch.signal, local]),
              },
              token,
              privacyRevision,
              open,
              transcribe,
            ),
          (result) => {
            if (result.status === "review_required")
              session.discardTranscript(result.revision);
          },
        ),
      ),
    prepare: (
      input: { revision: number; text: unknown; controls: readonly unknown[] },
      signal: AbortSignal,
    ) =>
      run(signal, async (local) => {
        let revision: number | undefined;
        const discard = () => {
          if (revision !== undefined)
            session.finishReviewDelivery(revision, false);
        };
        try {
          const result = await lease(
            "NLU",
            local,
            (dispatch) =>
              session.prepareReviewed(
                {
                  ...dispatch,
                  signal: AbortSignal.any([dispatch.signal, local]),
                },
                token,
                input,
                infer,
                (pending) => {
                  revision = pending;
                },
              ),
            discard,
          );
          if (revision === undefined) return result;
          return result.status !== "unavailable" &&
            !local.aborted &&
            session.finishReviewDelivery(revision, true)
            ? result
            : unavailable;
        } finally {
          discard();
        }
      }),
    click: (event: unknown, signal: AbortSignal) =>
      run(signal, () => session.click(token, event)),
  };
}
