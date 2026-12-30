import type { PrismaClient } from "@prisma/client";
import type { Readable } from "node:stream";
import { randomUUID } from "node:crypto";
import {
  ariTimeSnapshot,
  ambiguousAriHour,
  sameAriCorrection,
  type AriTimeSnapshot,
} from "./ari-time-evidence.js";
import type { createAriPersonalizationStore } from "./ari-personalization-store.js";
import { NluReviewSession } from "./nlu-review-session.js";
import { suggestAriSlots } from "./ari-conflict-slots.js";
import { isAriVoiceConfirmation } from "./ari-voice-confirmation.js";
import { authenticateAccessToken } from "./session-tokens.js";
import type { VoiceLearning } from "./voice-learning.js";
import {
  bindRunningExecution,
  bindRunningText,
  type Dispatch,
} from "./nlu-running-job.js";
import type { TextInference } from "./nlu-python-worker.js";
import { parseSttOutput, type WavTranscription } from "./stt-python-worker.js";
import { bindRunningStt, VoicePrivacy } from "./stt-running-job.js";

const unavailable = { status: "unavailable" } as const;
const stale = { status: "stale" } as const;
type Scope = Pick<
  Dispatch,
  "actorId" | "sessionId" | "ownerId" | "linkRevision"
>;
type VoiceProposal = {
  id: string;
  expiresAt: number;
  contributed?: boolean;
  clarifyVoice?: boolean;
  alternatives?: readonly string[];
  snapshot?: AriTimeSnapshot;
  learning?: {
    before: AriTimeSnapshot;
    corrected: "am" | "pm";
    consentToken: string;
    revision: number;
  };
};

/** One authenticated connection and calendar. The host closes it on
 * disconnect, inactivity, scope change or revocation. Never persist it. */
export class VoiceReviewSession {
  readonly #scope: Scope;
  readonly #review = new NluReviewSession();
  #revision = 0;
  #transcript?: string;
  #preparing = false;
  #pendingLearning?: {
    before: AriTimeSnapshot;
    corrected: "am" | "pm";
    consentToken: string;
    transcriptRevision: number;
  };
  #proposal?: VoiceProposal;
  #pendingDelivery?: number;
  #active?: AbortController;
  readonly #privacy: VoicePrivacy;

  constructor(
    private readonly db: PrismaClient,
    scope: Scope,
    private readonly clock: () => Date,
    private readonly personalization?: ReturnType<
      typeof createAriPersonalizationStore
    >,
    private readonly conversationId: string = randomUUID(),
    private readonly handsFree: boolean = false,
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
    this.#proposal = undefined;
    this.#pendingLearning = undefined;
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
    const pending =
      this.#pendingLearning?.transcriptRevision === revision
        ? this.#pendingLearning
        : undefined;
    this.#clearTurn();
    if (pending)
      this.#pendingLearning = {
        ...pending,
        transcriptRevision: this.#revision,
      };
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
      this.#pendingLearning = undefined;
      if (
        result.status === "clarification_required" &&
        this.personalization &&
        typeof input.text === "string"
      ) {
        const hour = ambiguousAriHour(input.text, result.questions);
        if (hour !== undefined) {
          try {
            const suggestion = await this.personalization.suggest(token, {
              hour,
              explicitPeriod: false,
              clarificationPending: false,
            });
            if (edited.revision !== this.#revision) return unavailable;
            if (suggestion.status === "ok" && suggestion.period) {
              return {
                ...result,
                questions: [
                  `¿A las ${hour} de la ${suggestion.period === "am" ? "mañana" : "tarde"}?`,
                ],
                transcriptRevision: edited.revision,
              };
            }
          } catch {
            /* Keep the original question when personalization is unavailable. */
          }
        }
      }
      return { ...result, transcriptRevision: edited.revision };
    }
    this.#transcript = undefined;
    if (
      result.status === "review" &&
      result.views.length === 1 &&
      !("answers" in result)
    ) {
      const view = result.views[0];
      if (
        view.scope === "OWN" &&
        view.action === "CREATE_EVENT" &&
        dispatch.actorId === dispatch.ownerId &&
        dispatch.linkRevision === null
      ) {
        const snapshot =
          "fields" in view ? ariTimeSnapshot(view.fields) : undefined;
        const pending = this.#pendingLearning;
        const learning =
          snapshot &&
          pending &&
          pending.transcriptRevision === edited.revision &&
          sameAriCorrection(pending.before, snapshot, pending.corrected)
            ? {
                before: pending.before,
                corrected: pending.corrected,
                consentToken: pending.consentToken,
                revision: edited.revision,
              }
            : undefined;
        this.#proposal = {
          id: view.proposalId,
          expiresAt: view.expiresAt,
          snapshot,
          learning,
        };
      }
    }
    this.#pendingLearning = undefined;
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

  async contribute(
    dispatch: Dispatch,
    proposalId: string,
    category: Parameters<VoiceLearning>[0],
    learn: VoiceLearning,
  ) {
    const proposal = this.#proposal;
    if (
      !this.#sameScope(dispatch) ||
      !proposal ||
      proposal.id !== proposalId ||
      proposal.contributed ||
      proposal.expiresAt <= this.clock().getTime() ||
      this.#active
    )
      return unavailable;
    proposal.contributed = true;
    try {
      return await bindRunningExecution(
        this.db,
        this.#cancellable(dispatch),
        "NLU",
        async (job) => {
          if (
            proposal !== this.#proposal ||
            proposal.expiresAt <= this.clock().getTime()
          )
            return unavailable;
          const ok = await learn(category, {
            signal: job.signal,
            deadline: job.deadline,
            isCurrent: job.isCurrent,
          });
          return ok ? ({ status: "evaluated" } as const) : unavailable;
        },
      )();
    } finally {
      if (proposal === this.#proposal) this.#active = undefined;
    }
  }

  /** A separate, non-editable audio turn. Only a successfully settled STT job
   * can hand this one-shot capability back to the authenticated coordinator. */
  async hearConfirmation(
    dispatch: Dispatch,
    token: string,
    privacyRevision: number,
    proposalId: string,
    open: () => Readable,
    worker: WavTranscription,
  ) {
    const proposal = this.#proposal;
    const live = () =>
      proposal !== undefined &&
      this.#proposal === proposal &&
      proposal.id === proposalId &&
      this.clock().getTime() < proposal.expiresAt &&
      VoicePrivacy.current(this.#privacy, privacyRevision, dispatch);
    if (!live() || dispatch.signal.aborted || this.#active) return unavailable;
    const job = this.#cancellable(dispatch);
    try {
      const heard = await bindRunningStt(
        this.db,
        job,
        token,
        open,
        worker,
        this.clock,
        this.#privacy,
        privacyRevision,
      )();
      if (!live() || job.signal.aborted || heard.status === "unavailable")
        return unavailable;
      if (
        this.handsFree &&
        heard.status === "review_required" &&
        (heard.confidence === undefined || heard.confidence < 0.85)
      )
        return { status: "repeat" } as const;
      const phrase =
        heard.status === "review_required" ? heard.text.toLowerCase() : "";
      // Vosk can return the third-person past tense for a first-person command.
      // Never treat it as consent. Offer one distinct, fresh utterance instead.
      if (proposal && phrase === "confirmó" && !proposal.clarifyVoice) {
        proposal.clarifyVoice = true;
        return { status: "repeat_phrase" } as const;
      }
      if (
        /\b(?:mejor|cambia(?:la|r)?|cámbiala)\b.*\ba\s+las?\s+(?:\d{1,2}|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\b/iu.test(
          phrase,
        ) ||
        /^dije\s+(?:por|de)\s+la\s+(?:mañana|tarde|noche)[.]?$/iu.test(
          phrase.trim(),
        )
      ) {
        const interpretation =
          /^dije\s+(?:por|de)\s+la\s+(mañana|tarde|noche)[.]?$/iu.exec(
            phrase.trim(),
          );
        let generation: string | null = null;
        if (interpretation && proposal?.snapshot && this.personalization) {
          try {
            const consent = await this.personalization.get(token);
            if (!live() || job.signal.aborted) return unavailable;
            if (consent.status === "ok" && consent.enabled)
              generation = consent.generation;
          } catch {
            /* Learning never interrupts the conversation. */
          }
        }
        if (!live() || job.signal.aborted) return unavailable;
        const before = proposal?.snapshot;
        this.#clearTurn();
        if (
          interpretation &&
          interpretation[1].toLowerCase() !== "noche" &&
          before &&
          generation
        ) {
          this.#pendingLearning = {
            before,
            corrected:
              interpretation[1].toLowerCase() === "mañana" ? "am" : "pm",
            consentToken: generation,
            transcriptRevision: this.#revision,
          };
        }
        this.#transcript =
          heard.status === "review_required" ? heard.text : undefined;
        return {
          status: "review_required",
          text: this.#transcript!,
          revision: this.#revision,
        } as const;
      }
      if (
        !isAriVoiceConfirmation(phrase) &&
        !(
          !this.handsFree &&
          proposal?.clarifyVoice &&
          phrase === "guarda esta cita"
        )
      )
        return { status: "repeat" } as const;
      let applied = false;
      return {
        status: "heard",
        apply: () => {
          if (applied || !live() || job.signal.aborted)
            return Promise.resolve(unavailable);
          applied = true;
          return this.click(token, { action: "confirm", proposalId });
        },
      } as const;
    } finally {
      if (proposal === this.#proposal) this.#active = undefined;
    }
  }

  async click(token: string, event: unknown) {
    if (this.#pendingDelivery !== undefined) return unavailable;
    const proposal = this.#proposal;
    const confirm =
      typeof event === "object" &&
      event !== null &&
      Object.keys(event).length === 2 &&
      "action" in event &&
      event.action === "confirm" &&
      "proposalId" in event &&
      event.proposalId === proposal?.id;
    if (confirm && proposal && proposal.expiresAt > this.clock().getTime()) {
      const result = await this.#review.click(token, event);
      if (result.status === "overlap" && proposal.snapshot) {
        const alternatives = await suggestAriSlots(
          this.db,
          token,
          this.#scope,
          proposal.snapshot,
          this.clock,
        );
        if (
          proposal !== this.#proposal ||
          proposal.expiresAt <= this.clock().getTime()
        )
          return unavailable;
        proposal.alternatives = alternatives;
        return { ...result, alternatives };
      }
      if (result.status === "created" || result.status === "replayed")
        await this.#recordLearning(token, proposal);
      if (result.status !== "invalid" && result.status !== "unavailable")
        return result;
      if (!proposal.snapshot) return result;
      try {
        const found = await this.db.$transaction(async (tx) => {
          const actor = await authenticateAccessToken(tx, token, this.clock);
          if (
            !actor ||
            actor.userId !== this.#scope.actorId ||
            actor.sessionId !== this.#scope.sessionId ||
            actor.userId !== this.#scope.ownerId ||
            this.#scope.linkRevision !== null
          )
            return false;
          const rows = await tx.$queryRaw<Array<{ appointment_id: string }>>`
            SELECT appointment_id FROM timed_appointment_requests
            WHERE owner_id = ${actor.userId}::uuid AND request_key = ${proposal.id}::uuid
          `;
          return rows.length === 1;
        });
        if (
          proposal !== this.#proposal ||
          proposal.expiresAt <= this.clock().getTime()
        )
          return unavailable;
        if (found) {
          await this.#recordLearning(token, proposal);
          return { status: "replayed" } as const;
        }
      } catch {
        return unavailable;
      }
    } else if (!confirm) {
      const result = await this.#review.click(token, event);
      if (result.status === "discarded" && this.#proposal === proposal)
        this.#proposal = undefined;
      return result;
    }
    return unavailable;
  }

  async chooseAlternative(token: string, proposalId: string, startsAt: string) {
    if (this.#pendingDelivery !== undefined) return unavailable;
    const proposal = this.#proposal;
    const available = () =>
      proposal &&
      proposal === this.#proposal &&
      proposal.id === proposalId &&
      proposal.expiresAt > this.clock().getTime() &&
      proposal.alternatives?.includes(startsAt);
    if (!available() || !proposal?.snapshot) return stale;
    const stillFree = await suggestAriSlots(
      this.db,
      token,
      this.#scope,
      proposal.snapshot,
      this.clock,
    );
    if (!available() || !stillFree.includes(startsAt)) return stale;
    this.#clearTurn();
    // Seed only a review revision. The usual parser validates the new full
    // instruction before a fresh confirmation capability can be issued.
    this.#transcript = "Revisar el horario de la cita";
    return { status: "review_required", revision: this.#revision } as const;
  }

  async #recordLearning(token: string, proposal: VoiceProposal) {
    const learning = proposal.learning,
      snapshot = proposal.snapshot;
    if (
      !this.personalization ||
      !learning ||
      !snapshot ||
      this.#proposal !== proposal ||
      this.#revision !== learning.revision
    )
      return;
    try {
      await this.personalization.recordConfirmed(
        token,
        {
          consentToken: learning.consentToken,
          deduplicationId: proposal.id,
          sessionId: this.conversationId,
          context: { hour: snapshot.hour },
          previous: learning.before.period,
          corrected: learning.corrected,
          correctionKind: "interpretation",
          correctedRevision: learning.revision,
          savedRevision: learning.revision,
          savedPeriod: snapshot.period,
          outcome: "saved",
        },
        async (tx, actor) => {
          if (
            this.#proposal !== proposal ||
            this.#revision !== learning.revision ||
            actor.userId !== this.#scope.ownerId ||
            actor.userId !== this.#scope.actorId ||
            actor.sessionId !== this.#scope.sessionId
          )
            return false;
          const rows = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT a.id FROM timed_appointment_requests r
          JOIN timed_appointments a ON a.id = r.appointment_id AND a.owner_id = r.owner_id
          WHERE r.owner_id = ${actor.userId}::uuid AND r.request_key = ${proposal.id}::uuid
            AND a.version = 1 AND a.deleted_at IS NULL AND a.cancelled_at IS NULL
            AND a.starts_at = ${new Date(snapshot.start)}::timestamptz
            AND a.ends_at IS NOT DISTINCT FROM ${snapshot.end ? new Date(snapshot.end) : null}::timestamptz
            AND a.time_zone = ${snapshot.timeZone}
          FOR SHARE OF a
        `;
          return (
            rows.length === 1 &&
            this.#proposal === proposal &&
            this.#revision === learning.revision
          );
        },
      );
    } catch {
      /* A failure to learn must not change the appointment result. */
    }
  }
}
