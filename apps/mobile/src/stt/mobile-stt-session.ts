import {
  createMobileSession,
  type RefreshStore,
} from "../session/mobile-session.js";

const unavailable = { status: "unavailable" } as const;

type Review = { status: "review_required"; text: string; revision: number };
type Transcribe = (
  signal: AbortSignal,
) => Promise<Review | { status: "unavailable" | "stale" | "invalid" }>;

/**
 * Local STT adapter for an authenticated mobile session. The host owns the
 * transport and microphone consent. Never pass credentials to the recognizer.
 * A lock invalidates both pending session checks and a running transcription.
 */
export function createMobileSttSession(origin: string, store: RefreshStore) {
  const session = createMobileSession(origin, store);
  let turn:
    | { sessionId: string; controller: AbortController; reviewing: boolean }
    | undefined;
  function cancelSpeech() {
    const previous = turn;
    turn = undefined;
    previous?.controller.abort();
  }
  function lock() {
    session.lock();
    cancelSpeech();
  }
  async function loadCurrentSession() {
    const pending = turn;
    const state = await session.loadCurrentSession();
    if (
      pending &&
      turn === pending &&
      (state.status !== "active" || state.id !== pending.sessionId)
    )
      cancelSpeech();
    return state;
  }
  return {
    ...session,
    lock,
    cancelSpeech,
    loadCurrentSession,
    verify(input: Parameters<typeof session.verify>[0]) {
      lock();
      return session.verify(input);
    },
    resumeAfterDeviceAuthentication() {
      lock();
      return session.resumeAfterDeviceAuthentication();
    },
    purge() {
      const purging = session.purge();
      cancelSpeech();
      return purging;
    },
    signOut() {
      const closing = session.signOut();
      cancelSpeech();
      return closing;
    },
    async transcribe(expectedSessionId: string, run: Transcribe) {
      if ((turn && !turn.reviewing) || !expectedSessionId) return unavailable;
      const controller = new AbortController();
      const previous = turn;
      const request = {
        sessionId: expectedSessionId,
        controller,
        reviewing: false,
      };
      turn = request;
      previous?.controller.abort();
      const current = () => turn === request && !controller.signal.aborted;
      try {
        if (!current()) return unavailable;
        await loadCurrentSession();
        if (!current()) return unavailable;
        const result = await run(controller.signal);
        if (result.status !== "review_required" || !current())
          return unavailable;
        await loadCurrentSession();
        if (!current()) return unavailable;
        // Retain the session binding and cancellation handle, never the transcript.
        request.reviewing = true;
        return {
          status: "review_required",
          text: result.text,
          revision: result.revision,
        } as const;
      } catch {
        return unavailable;
      } finally {
        if (turn === request && !request.reviewing) cancelSpeech();
      }
    },
  };
}
