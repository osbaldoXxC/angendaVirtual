import type { PrismaClient } from "@prisma/client";
import type { Readable } from "node:stream";
import { NluReviewSession } from "./nlu-review-session.js";
import { bindRunningText, type Dispatch } from "./nlu-running-job.js";
import type { TextInference } from "./nlu-python-worker.js";
import { parseSttOutput, type WavTranscription } from "./stt-python-worker.js";
import { bindRunningStt, VoicePrivacy } from "./stt-running-job.js";

const unavailable = { status: "unavailable" } as const;
const stale = { status: "stale" } as const;
type Scope = Pick<
  Dispatch,
  "actorId" | "sessionId" | "ownerId" | "linkRevision"
>;

/** One authenticated connection and calendar. The host closes it on
 * disconnect, inactivity, scope change or revocation. Never persist it. */
export class VoiceReviewSession {
  readonly #scope: Scope;
  readonly #review = new NluReviewSession();
  #revision = 0;
  #transcript?: string;
  #preparing = false;
  #pendingDelivery?: number;
  #active?: AbortController;
  readonly #privacy: VoicePrivacy;

  constructor(
    private readonly db: PrismaClient,
    scope: Scope,
    private readonly clock: () => Date,
  ) {
    const { actorId, sessionId, ownerId, linkRevision } = scope;
    this.#scope = { actorId, sessionId, ownerId, linkRevision };
    this.#privacy = new VoicePrivacy(this.#scope);
  }

  #sameScope(dispatch: Dispatch) {
    const { actorId, sessionId, ownerId, linkRevision } = this.#scope;
    return (
      dispatch.actorId === actorId &&
      dispatch.sessionId === sessionId &&
      dispatch.ownerId === ownerId &&
      dispatch.linkRevision === linkRevision
    );
  }

  close() {
    this.#privacy.revoke();
    this.#clearTurn();
  }

  configure(token: string, input: unknown) {
    this.#clearTurn();
    return this.#privacy.configure(this.db, token, input, this.clock);
  }

  #clearTurn() {
    ++this.#revision;
    this.#active?.abort();
    this.#active = undefined;
    this.#transcript = undefined;
    this.#preparing = false;
    this.#pendingDelivery = undefined;
    this.#review.close();
  }

  #cancellable(dispatch: Dispatch): Dispatch {
    const controller = new AbortController();
    this.#active = controller;
    return {
      ...dispatch,
      signal: AbortSignal.any([dispatch.signal, controller.signal]),
    };
  }

  async transcribe(
    dispatch: Dispatch,
    token: string,
    privacyRevision: number,
    open: () => Readable,
    worker: WavTranscription,
  ) {
    if (!VoicePrivacy.current(this.#privacy, privacyRevision, dispatch))
      return unavailable;
    this.#clearTurn();
    const revision = this.#revision;
    const result = await bindRunningStt(
      this.db,
      this.#cancellable(dispatch),
      token,
      open,
      worker,
      this.clock,
      this.#privacy,
      privacyRevision,
    )();
    if (revision !== this.#revision) return stale;
    this.#active = undefined;
    if (result.status !== "review_required") return result;
    this.#transcript = result.text;
    return { ...result, revision };
  }

  discardTranscript(revision: number) {
    if (revision === this.#revision) this.#clearTurn();
  }

  edit(revision: number, text: unknown) {
    if (
      !this.#transcript ||
      revision !== this.#revision ||
      this.#pendingDelivery !== undefined
    )
      return stale;
    const value = parseSttOutput({ status: "review_required", text });
    if (value.status !== "review_required")
      return { status: "invalid" } as const;
    this.#clearTurn();
    this.#transcript = value.text;
    return { ...value, revision: this.#revision };
  }

  /** Called only by the authenticated host after the user submits the visible
   * revision. Interpretation requires a separate NLU lease. */
  async prepare(
    dispatch: Dispatch,
    token: string,
    revision: number,
    controls: readonly unknown[],
    infer: TextInference,
  ) {
    if (!this.#sameScope(dispatch)) return unavailable;
    if (!this.#transcript || revision !== this.#revision || this.#preparing)
      return stale;
    const text = this.#transcript;
    this.#preparing = true;
    try {
      const result = await this.#review.prepare(
        bindRunningText(
          this.db,
          this.#cancellable(dispatch),
          token,
          text,
          controls,
          infer,
          this.clock,
        ),
      );
      return revision === this.#revision ? result : stale;
    } finally {
      if (revision === this.#revision) {
        this.#preparing = this.#pendingDelivery === revision;
        this.#active = undefined;
      }
    }
  }

  /** The transport submits the visible revision and any edits in one request. */
  async prepareReviewed(
    dispatch: Dispatch,
    token: string,
    input: {
      revision: number;
      text: unknown;
      controls: readonly unknown[];
    },
    infer: TextInference,
    onPendingDelivery?: (revision: number) => void,
  ) {
    if (!this.#sameScope(dispatch)) return unavailable;
    const edited = this.edit(input.revision, input.text);
    if (edited.status !== "review_required") return unavailable;
    if (onPendingDelivery) {
      this.#pendingDelivery = edited.revision;
      onPendingDelivery(edited.revision);
    }
    const result = await this.prepare(
      dispatch,
      token,
      edited.revision,
      input.controls,
      infer,
    );
    if (edited.revision !== this.#revision || result.status === "stale")
      return unavailable;
    if (
      result.status === "clarification_required" ||
      result.status === "split_required"
    ) {
      return { ...result, transcriptRevision: edited.revision };
    }
    this.#transcript = undefined;
    return result;
  }

  finishReviewDelivery(revision: number, deliver: boolean) {
    if (revision !== this.#pendingDelivery || revision !== this.#revision)
      return false;
    if (deliver) {
      this.#pendingDelivery = undefined;
      this.#preparing = false;
    } else {
      this.#clearTurn();
    }
    return true;
  }

  click(token: string, event: unknown) {
    if (this.#pendingDelivery !== undefined)
      return Promise.resolve(unavailable);
    return this.#review.click(token, event);
  }
}
