import { LoadingSkeleton } from "./LoadingSkeleton";
import { images } from "./brand-assets";
import { AriLearningControls } from "./AriLearningControls";
import { createLiveCapture, type LiveCapture } from "./ari-live-capture";
import { reviseAriTime } from "./ari-timed-revision";
import { Glyph } from "./WorkspaceNavigation";
import { ChatHistory, ChatTranscript, useChatHistory } from "./ChatHistory";
import { useEffect, useRef, useState } from "react";
import { VisitVoiceTurn } from "./VisitVoiceTurn";
import { NluVisitClarification, visitDraft } from "./NluVisitClarification";
import { NluCreationDraft } from "./NluCreationDraft";
import {
  CIVIL_TITLE_QUESTION,
  civilTitleText,
  NluCivilTitleClarification,
} from "./NluCivilTitleClarification";
import { ambiguousClock, NluClockClarification } from "./NluClockClarification";
import {
  ambiguousWeekday,
  NluWeekdayClarification,
} from "./NluWeekdayClarification";
import type { Locale } from "./messages";
import { getWithSession, post } from "./http";
import { callReply } from "./ari-reply";
import {
  VoiceCall,
  callDefaults,
  canInterpretSpeech,
  callLabels,
  type CallState,
  type CallSession,
} from "./ari-call";
import { startWavCapture } from "./wavMicrophone";
import { VoicePrivacyPanel, type VoicePreferences } from "./VoicePrivacyPanel";
import {
  createLocalVoiceFeedback,
  confirmationText,
  notices,
  type Playback,
  type VoiceNotice,
} from "./localVoiceFeedback";

type CreationCommon = Readonly<{
  title: string;
  reason: string;
  place: string;
  modality: string;
  address?: string;
  visibility: string;
  priority: string;
}>;
type TimedCreation = CreationCommon &
  Readonly<{
    type?: "TIMED";
    startsAt: string;
    endsAt?: string;
    timeZone: string;
  }>;
type CivilCreation = CreationCommon &
  (
    | Readonly<{ type: "DATE_ONLY"; startDate: string }>
    | Readonly<{
        type: "ALL_DAY";
        startDate: string;
        endDate: string;
        busy: boolean;
      }>
  );
/** The host owns the authenticated server turn. Never expose the turn object. */
export type NluView = Readonly<{
  step?: number;
  proposalId: string;
  expiresAt: number;
  action: "CREATE_EVENT" | "CANCEL_EVENT" | "COMPLETE_EVENT";
  scope: "OWN" | "DELEGATED";
  fields?: TimedCreation | CivilCreation;
  title?: string;
  startsAt?: string;
  timeZone?: string;
}>;
export type DayAnswer = Readonly<{
  step: number;
  date: string;
  throughDate?: string;
  titleText?: string;
  priority?: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  timeZone: string;
  partial: boolean;
  items: readonly {
    kind: "TIMED" | "ALL_DAY" | "DATE_ONLY";
    title: string;
    startsAt?: string;
    endsAt?: string;
    startDate?: string;
    endDate?: string;
  }[];
}>;
export type BusyAnswer = Readonly<{
  step: number;
  date: string;
  timeZone: string;
  partial: true;
  allDayBusy: boolean;
  intervals: readonly { startsAt: string; endsAt: string }[];
}>;
type ReadAnswer = DayAnswer | BusyAnswer;
type ClarificationStep = Readonly<{
  step: number;
  start: number;
  end: number;
  questions: readonly string[];
}>;
export type NluPrepared =
  | {
      status: "review";
      views: readonly NluView[];
      answers?: readonly ReadAnswer[];
    }
  | { status: "unsupported" | "split_required"; questions: readonly string[] }
  | {
      status: "clarification_required";
      questions: readonly string[];
      steps?: readonly ClarificationStep[];
      continuationId?: string;
    }
  | { status: "unavailable" }
  | { status: "unauthorized" };
export type NluClick =
  | { action: "confirm" | "discard"; proposalId: string }
  | {
      action: "confirm-overlap";
      proposalId: string;
      confirmationToken: string;
    };
export type NluClickResult = {
  status: string;
  confirmationToken?: string;
  text?: string;
  revision?: number;
  confidence?: number;
  alternatives?: readonly string[];
};
type Controls = readonly {
  timeZone?: string;
  visibility?: "PRIVATE" | "SHARED";
}[];
const correctionOptions = {
  morning: ["Por la mañana", "Morning"],
  afternoon: ["Por la tarde", "Afternoon"],
  evening: ["Por la noche", "Evening"],
  in_person: ["Presencial", "In person"],
  virtual: ["Virtual", "Virtual"],
  phone: ["Telefónica", "Phone"],
  unclear: ["Quería aclarar o rechazar", "I was clarifying or declining"],
} as const;
type Correction = keyof typeof correctionOptions;
export interface VoiceTransport {
  chooseAlternative?(
    proposalId: string,
    startsAt: string,
    signal: AbortSignal,
  ): Promise<NluClickResult | undefined>;
  beginLive?(
    revision: number | Promise<number | undefined>,
    signal: AbortSignal,
    partial: (text: string) => void,
    proposalId?: string,
  ): LiveCapture | undefined;
  contribute?(
    proposalId: string,
    category: Correction,
    signal: AbortSignal,
  ): Promise<boolean>;
  confirm?(
    audio: Blob,
    signal: AbortSignal,
    privacyRevision: number,
    proposalId: string,
  ): Promise<NluClickResult>;
  configure(
    preferences: VoicePreferences & { handsFree?: true },
    signal: AbortSignal,
    expectedSession?: string,
  ): Promise<
    | { status: "configured"; revision: number; corrections?: boolean }
    | { status: "unavailable" | "unauthorized" }
  >;
  transcribe(
    audio: Blob,
    signal: AbortSignal,
    privacyRevision: number,
  ): Promise<
    | {
        status: "review_required";
        text: string;
        revision: number;
        confidence?: number;
      }
    | { status: "invalid" | "stale" | "unavailable" | "unauthorized" }
  >;
  prepare(
    input: { revision: number; text: string; controls: Controls },
    signal: AbortSignal,
  ): Promise<NluPrepared & { transcriptRevision?: number }>;
  click(event: NluClick, signal: AbortSignal): Promise<NluClickResult>;
}

type FeedbackRating = "positive" | "negative";
type FeedbackReason = "accuracy" | "completeness" | "clarity";

export interface NluTransport {
  voice?: VoiceTransport;
  prepare(
    input: {
      text: string;
      controls: Controls;
      conversationId?: string | null;
      continuationId?: string;
    },
    signal: AbortSignal,
  ): Promise<NluPrepared>;
  click(event: NluClick, signal: AbortSignal): Promise<NluClickResult>;
  feedback?(value: {
    rating: FeedbackRating;
    reason?: FeedbackReason;
  }): Promise<"recorded" | "unauthorized" | "unavailable">;
  /** Discard the server-owned turn and its pending proposals. */
  close(): void;
}

const jobIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const nluRoot = "/api/v1/ml/";
const nluUnavailable = { status: "unavailable" } as const;
const nluUnauthorized = { status: "unauthorized" } as const;

function waitForNluPoll(signal: AbortSignal, milliseconds: number) {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve(true);
    }, milliseconds);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function publicNluResult(value: unknown): NluPrepared {
  if (!value || typeof value !== "object" || !("status" in value))
    return nluUnavailable;
  const result = value as Record<string, unknown>;
  if (
    result.status === "review" &&
    Array.isArray(result.views) &&
    (result.answers === undefined || Array.isArray(result.answers))
  )
    return value as NluPrepared;
  if (
    (result.status === "unsupported" ||
      result.status === "split_required" ||
      result.status === "clarification_required") &&
    Array.isArray(result.questions) &&
    result.questions.every((item) => typeof item === "string")
  )
    return value as NluPrepared;
  return nluUnavailable;
}

/** Submit once, observe the same authenticated job, and keep only its ID in RAM. */
export function createHttpNluTransport({
  feedbackEnabled = false,
  voiceEnabled = import.meta.env?.VITE_AGENDA_NLU_VOICE === "1",
}: { feedbackEnabled?: boolean; voiceEnabled?: boolean } = {}): NluTransport {
  let generation = 0;
  let jobId: string | undefined;
  let voiceId: string | undefined;
  let interruptPreparation: (() => void) | undefined;
  const cancellations = new Set<Promise<unknown>>();

  function cancel(id: string) {
    const request = post(`${nluRoot}${id}/cancel`, {}).catch(() => {});
    cancellations.add(request);
    void request.then(() => cancellations.delete(request));
  }

  const revokeVoice = (id: string) => {
    return post(`${nluRoot}voice/${id}/revoke`, {}).catch(() => {});
  };

  function close() {
    generation++;
    interruptPreparation?.();
    interruptPreparation = undefined;
    const current = jobId;
    jobId = undefined;
    if (current) cancel(current);
    const currentVoice = voiceId;
    voiceId = undefined;
    if (currentVoice) revokeVoice(currentVoice);
  }

  async function voiceRequest(
    operation: string,
    body: Blob | object,
    signal: AbortSignal,
  ) {
    const id = voiceId;
    if (!id || signal.aborted) return;
    const audio = body instanceof Blob;
    try {
      const response = await fetch(`${nluRoot}voice/${id}/${operation}`, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        headers: {
          Accept: "application/json",
          "X-Agenda-CSRF": "1",
          "Content-Type": audio ? "audio/wav" : "application/json",
        },
        body: audio ? body : JSON.stringify(body),
        signal,
      });
      if (signal.aborted || voiceId !== id) return;
      if (response.status === 401) return nluUnauthorized;
      if (response.status === 503 && /^live\/[^/]+$/.test(operation))
        return nluUnavailable;
      if (
        response.status === 400 ||
        response.status === 413 ||
        response.status === 415
      )
        return { status: "invalid" } as const;
      if (!response.ok) return;
      const result = await response.json();
      if (
        !signal.aborted &&
        voiceId === id &&
        typeof result?.status === "string"
      )
        return result;
    } catch {
      return;
    }
  }

  let liveSupported = false;
  const voice: VoiceTransport | undefined = voiceEnabled
    ? {
        beginLive(revision, signal, partial, proposalId) {
          return liveSupported && voiceId
            ? createLiveCapture(
                revision,
                signal,
                voiceRequest,
                partial,
                proposalId,
              )
            : undefined;
        },
        async configure(settings, signal, expectedSession) {
          const expected = generation;
          if (signal.aborted) return nluUnavailable;
          try {
            if (settings.handsFree) {
              // Renew expired access through the existing safe read. Never
              // replay a voice POST or carry consent into a different session.
              const session = await getWithSession("/api/v1/auth/sessions");
              if (expected !== generation || signal.aborted)
                return nluUnavailable;
              if (session.status === 401) return nluUnauthorized;
              if (!session.ok) return nluUnavailable;
              const current = await session.json();
              if (expected !== generation || signal.aborted)
                return nluUnavailable;
              if (
                !expectedSession ||
                current?.currentSessionId !== expectedSession
              )
                return nluUnauthorized;
            }
            const response = await post(`${nluRoot}voice/configure`, settings);
            if (response.status === 401) return nluUnauthorized;
            if (!response.ok) return nluUnavailable;
            const value = await response.json();
            if (
              value?.status !== "configured" ||
              !jobIdPattern.test(value.id) ||
              !Number.isSafeInteger(value.revision) ||
              value.revision < 1
            )
              return nluUnavailable;
            if (expected !== generation || signal.aborted) {
              revokeVoice(value.id);
              return nluUnavailable;
            }
            const previous = voiceId;
            voiceId = value.id;
            liveSupported = value.live === true;
            if (previous) await revokeVoice(previous);
            if (voiceId !== value.id || signal.aborted) return nluUnavailable;
            return {
              status: "configured",
              revision: value.revision,
              ...(value.corrections === true ? { corrections: true } : {}),
            };
          } catch {
            return nluUnavailable;
          }
        },
        async contribute(proposalId, category, signal) {
          if (
            !jobIdPattern.test(proposalId) ||
            !Object.hasOwn(correctionOptions, category)
          )
            return false;
          const result = await voiceRequest(
            "correction",
            { proposalId, category, consent: true },
            signal,
          );
          return result?.status === "evaluated";
        },
        async confirm(audio, signal, revision, proposalId) {
          if (
            audio.type !== "audio/wav" ||
            audio.size < 44 ||
            audio.size > 1_920_044 ||
            !Number.isSafeInteger(revision) ||
            revision < 1 ||
            !jobIdPattern.test(proposalId)
          )
            return { status: "invalid" };
          const result = await voiceRequest(
            `confirm/${revision}/${proposalId}`,
            audio,
            signal,
          );
          return result ?? nluUnavailable;
        },
        async transcribe(audio, signal, privacyRevision) {
          if (
            audio.type !== "audio/wav" ||
            audio.size < 44 ||
            audio.size > 1_920_044 ||
            !Number.isSafeInteger(privacyRevision) ||
            privacyRevision < 1
          )
            return { status: "invalid" };
          const result = await voiceRequest(
            `transcribe/${privacyRevision}`,
            audio,
            signal,
          );
          if (
            result?.status === "review_required" &&
            typeof result.text === "string" &&
            result.text.length <= 1024 &&
            Number.isSafeInteger(result.revision) &&
            result.revision > 0
          )
            return {
              status: "review_required",
              text: result.text,
              revision: result.revision,
              ...(typeof result.confidence === "number" &&
              Number.isFinite(result.confidence) &&
              result.confidence >= 0 &&
              result.confidence <= 1
                ? { confidence: result.confidence }
                : {}),
            };
          if (result?.status === "unauthorized") return nluUnauthorized;
          if (result?.status === "invalid" || result?.status === "stale")
            return { status: result.status };
          return nluUnavailable;
        },
        async prepare(input, signal) {
          const result = await voiceRequest("prepare", input, signal);
          if (result?.status === "unauthorized") return nluUnauthorized;
          const value = publicNluResult(result);
          return Number.isSafeInteger(result?.transcriptRevision) &&
            result.transcriptRevision > 0
            ? { ...value, transcriptRevision: result.transcriptRevision }
            : value;
        },
        async click(event, signal) {
          const result = await voiceRequest("click", event, signal);
          return result
            ? {
                status: result.status,
                ...(typeof result.confirmationToken === "string"
                  ? { confirmationToken: result.confirmationToken }
                  : {}),
                ...(Array.isArray(result.alternatives)
                  ? { alternatives: result.alternatives }
                  : {}),
              }
            : nluUnavailable;
        },
        chooseAlternative(proposalId, startsAt, signal) {
          return voiceRequest("alternative", { proposalId, startsAt }, signal);
        },
      }
    : undefined;

  return {
    voice,
    close,
    feedback: feedbackEnabled
      ? async (value) => {
          const current = jobId;
          if (!current) return "unavailable";
          try {
            const response = await post(`${nluRoot}${current}/feedback`, value);
            if (current !== jobId) return "unavailable";
            if (response.status === 401) return "unauthorized";
            return response.status === 204 ? "recorded" : "unavailable";
          } catch {
            return "unavailable";
          }
        }
      : undefined,
    async prepare(input, signal) {
      close();
      const expected = generation;
      let id: string | undefined;
      const live = () => expected === generation && !signal.aborted;
      if (!live()) return nluUnavailable;
      const preparation = new AbortController();
      const interrupt = () => preparation.abort();
      interruptPreparation = interrupt;
      const interrupted = new Promise<null>((resolve) => {
        preparation.signal.addEventListener("abort", () => resolve(null), {
          once: true,
        });
      });
      const onAbort = () => {
        if (expected === generation) close();
      };
      signal.addEventListener("abort", onAbort, { once: true });
      try {
        if (cancellations.size > 0) {
          // A replacement and the preceding cancellation share the write
          // guard. Finish retiring the old job before admitting a new one.
          const timeout = setTimeout(interrupt, 120_000);
          try {
            const stopped = await Promise.race([
              Promise.all(cancellations),
              interrupted,
            ]);
            if (!stopped || !live()) return nluUnavailable;
          } finally {
            clearTimeout(timeout);
          }
        }
        const agenda = await Promise.race([
          getWithSession("/api/v1/appointments/mine").then(
            async (response) => ({
              status: response.status,
              scope: response.ok && live() ? await response.json() : null,
            }),
          ),
          interrupted,
        ]);
        if (!agenda || !live()) return nluUnavailable;
        if (agenda.status === 401) return nluUnauthorized;
        const { scope } = agenda;
        if (
          !live() ||
          typeof scope?.ownerId !== "string" ||
          !jobIdPattern.test(scope.ownerId)
        )
          return nluUnavailable;

        const submitted = await Promise.race([
          post(nluRoot, {
            ownerId: scope.ownerId,
            text: input.text,
            controls: input.controls,
            continuationId: input.continuationId ?? null,
            conversationId: input.conversationId,
          }).then(async (response) => {
            if (response.status !== 201) return { status: response.status };
            // The mutation may have committed even after the caller stops
            // waiting. Read its receipt to cancel only that admitted job.
            const receipt = await response.json();
            const admittedId: unknown = receipt?.id;
            if (
              typeof admittedId !== "string" ||
              !jobIdPattern.test(admittedId)
            )
              return null;
            if (!live()) {
              cancel(admittedId);
              return null;
            }
            return { status: 201, id: admittedId };
          }),
          interrupted,
        ]);
        if (!submitted) return nluUnavailable;
        if (submitted.status === 401 && live()) return nluUnauthorized;
        id = submitted.id;
        if (!id) return nluUnavailable;
        if (!live()) {
          cancel(id);
          return nluUnavailable;
        }
        jobId = id;

        const timeout = setTimeout(interrupt, 120_000);
        let interval = 1000;
        try {
          while (
            live() &&
            (await waitForNluPoll(preparation.signal, interval))
          ) {
            if (!live() || preparation.signal.aborted) break;
            try {
              const snapshot = await Promise.race([
                getWithSession(`${nluRoot}${id}`).then(async (response) => ({
                  status: response.status,
                  state: response.ok ? await response.json() : null,
                })),
                interrupted,
              ]);
              if (!live() || preparation.signal.aborted || !snapshot) break;
              const { status, state } = snapshot;
              if (status === 401) {
                close();
                return nluUnauthorized;
              }
              if (status >= 500) {
                interval = Math.min(5000, interval * 2);
                continue;
              }
              if (state?.status === "SUCCEEDED")
                return publicNluResult(state.result);
              if (state?.status !== "WAITING" && state?.status !== "RUNNING")
                break;
              interval = state.status === "WAITING" ? 2000 : 1000;
            } catch {
              interval = Math.min(5000, interval * 2);
            }
          }
        } finally {
          clearTimeout(timeout);
        }
        if (live()) close();
        return nluUnavailable;
      } catch {
        if (live() && id) close();
        return nluUnavailable;
      } finally {
        if (interruptPreparation === interrupt)
          interruptPreparation = undefined;
        interrupt();
        signal.removeEventListener("abort", onAbort);
      }
    },
    async click(event, signal) {
      const current = jobId;
      if (!current || signal.aborted) return nluUnavailable;
      try {
        const response = await post(`${nluRoot}${current}/click`, event);
        if (signal.aborted || current !== jobId) return nluUnavailable;
        if (response.status === 401) return nluUnauthorized;
        if (!response.ok) return nluUnavailable;
        const result = await response.json();
        if (
          signal.aborted ||
          current !== jobId ||
          typeof result?.status !== "string"
        )
          return nluUnavailable;
        return {
          status: result.status,
          ...(typeof result.confirmationToken === "string"
            ? { confirmationToken: result.confirmationToken }
            : {}),
          ...(Array.isArray(result.alternatives)
            ? { alternatives: result.alternatives }
            : {}),
        };
      } catch {
        return nluUnavailable;
      }
    },
  };
}

const feedbackCopy = {
  "es-MX": {
    heading: "Valorar esta respuesta",
    rating: "Valoración",
    positive: "Útil",
    negative: "Poco útil",
    reason: "Motivo opcional",
    none: "Sin motivo",
    accuracy: "Exactitud",
    completeness: "Información completa",
    clarity: "Claridad",
    send: "Enviar valoración",
    sent: "Valoración guardada.",
    unavailable: "No se pudo guardar la valoración.",
    help: "Se envían tu valoración, el motivo si lo eliges y una referencia a la respuesta. Se conservan durante 30 días.",
  },
  "en-US": {
    heading: "Rate this response",
    rating: "Rating",
    positive: "Helpful",
    negative: "Not helpful",
    reason: "Optional reason",
    none: "No reason",
    accuracy: "Accuracy",
    completeness: "Completeness",
    clarity: "Clarity",
    send: "Send feedback",
    sent: "Feedback saved.",
    unavailable: "Could not save feedback.",
    help: "Your rating, any selected reason, and a reference to the response are sent and kept for 30 days.",
  },
} as const;

const copy = {
  "es-MX": {
    title: "Asistente de agenda",
    command: "Instrucción en español",
    zone: "Zona horaria IANA",
    visibility: "Visibilidad de citas nuevas",
    select: "Selecciona una opción",
    private: "Privada",
    shared: "Compartida",
    prepare: "Revisar instrucción",
    close: "Cerrar",
    confirm: "Confirmar esta propuesta",
    discard: "Descartar",
    overlap: "Hay un cruce de horario. ¿Deseas continuar?",
    confirmOverlap: "Confirmar este cruce",
    expired: "Propuesta vencida",
    unavailable: "No se pudo completar la solicitud. Inténtalo de nuevo.",
    applied: "Operación aplicada.",
    discarded: "Propuesta descartada.",
    clear: "Al editar la instrucción se descartan las propuestas anteriores.",
    loading: "Preparando…",
    localized: "Las instrucciones del asistente se interpretan en español.",
    create: "Crear cita",
    cancel: "Cancelar cita",
    complete: "Marcar cita como realizada",
    scope: { OWN: "Mi agenda", DELEGATED: "Agenda delegada seleccionada" },
    priority: "Prioridad",
    date: "Fecha y hora de inicio",
    end: "Fecha y hora de fin",
    mode: "Modalidad",
    place: "Lugar",
    reason: "Motivo",
    address: "Dirección",
  },
  "en-US": {
    title: "Calendar assistant",
    command: "Instruction in Spanish",
    zone: "IANA time zone",
    visibility: "Visibility for new appointments",
    select: "Select an option",
    private: "Private",
    shared: "Shared",
    prepare: "Review instruction",
    close: "Close",
    confirm: "Confirm this proposal",
    discard: "Discard",
    overlap: "The time overlaps another appointment. Continue?",
    confirmOverlap: "Confirm this overlap",
    expired: "Proposal expired",
    unavailable: "Could not complete the request. Try again.",
    applied: "Operation applied.",
    discarded: "Proposal discarded.",
    clear: "Editing the instruction discards previous proposals.",
    loading: "Preparing…",
    localized: "Assistant instructions are interpreted in Spanish.",
    create: "Create appointment",
    cancel: "Cancel appointment",
    complete: "Mark appointment completed",
    scope: { OWN: "My calendar", DELEGATED: "Selected delegated calendar" },
    priority: "Priority",
    date: "Start date and time",
    end: "End date and time",
    mode: "Mode",
    place: "Place",
    reason: "Reason",
    address: "Address",
  },
} as const;

function civilDate(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value))
    return false;
  const [year, month, day] = value.split("-").map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return (
    year >= 1 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <=
      [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  );
}

function supportedView(view: NluView) {
  if (view.action === "CREATE_EVENT") {
    const fields = view.fields;
    if (!fields || typeof fields !== "object") return false;
    if (fields.type === "DATE_ONLY" || fields.type === "ALL_DAY") {
      if (
        view.scope !== "OWN" ||
        "startsAt" in view ||
        "endsAt" in view ||
        "timeZone" in view ||
        "startsAt" in fields ||
        "endsAt" in fields ||
        "timeZone" in fields ||
        !civilDate(fields.startDate) ||
        ![
          fields.title,
          fields.reason,
          fields.place,
          fields.modality,
          fields.visibility,
          fields.priority,
        ].every((value) => typeof value === "string" && !!value.trim()) ||
        (fields.address !== undefined &&
          (typeof fields.address !== "string" || !fields.address.trim()))
      )
        return false;
      if (fields.type === "DATE_ONLY")
        return !("endDate" in fields) && !("busy" in fields);
      return (
        civilDate(fields.endDate) &&
        fields.endDate > fields.startDate &&
        typeof fields.busy === "boolean"
      );
    }
    return (
      (fields.type === undefined || fields.type === "TIMED") &&
      !("startDate" in fields) &&
      !("endDate" in fields) &&
      !("busy" in fields) &&
      (view.scope === "OWN" || view.scope === "DELEGATED")
    );
  }
  if (view.action === "CANCEL_EVENT") return view.scope === "OWN";
  return (
    view.action === "COMPLETE_EVENT" &&
    view.scope === "OWN" &&
    typeof view.title === "string" &&
    !!view.title.trim() &&
    typeof view.startsAt === "string" &&
    Number.isFinite(Date.parse(view.startsAt)) &&
    typeof view.timeZone === "string" &&
    !!view.timeZone.trim()
  );
}

function ProposalTime({
  value,
  zone,
  locale,
}: {
  value: string;
  zone: string;
  locale: Locale;
}) {
  try {
    const date = new Date(value);
    const day = new Intl.DateTimeFormat(locale, {
      timeZone: zone,
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(date);
    const clock = new Intl.DateTimeFormat(locale, {
      timeZone: zone,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(date);
    return (
      <time dateTime={value} title={value}>
        {day} · {clock}
      </time>
    );
  } catch {
    return <>{value}</>;
  }
}

function CreationDetails({
  compact,
  detail,
  locale,
}: {
  compact?: boolean;
  detail: TimedCreation | CivilCreation;
  locale: Locale;
}) {
  const t = copy[locale];
  const spanish = locale === "es-MX";
  const civil = detail.type === "DATE_ONLY" || detail.type === "ALL_DAY";
  return (
    <dl>
      {civil ? (
        <>
          <dt>{spanish ? "Tipo de fecha" : "Date type"}</dt>
          <dd>
            {detail.type === "DATE_ONLY"
              ? spanish
                ? "Sin hora"
                : "No time set"
              : spanish
                ? "Día completo"
                : "All day"}
          </dd>
          <dt>{spanish ? "Fecha de inicio" : "Start date"}</dt>
          <dd>{detail.startDate}</dd>
          {detail.type === "ALL_DAY" && (
            <>
              <dt>{spanish ? "Día de fin excluido" : "Exclusive end date"}</dt>
              <dd>{detail.endDate}</dd>
              <dt>{spanish ? "Disponibilidad" : "Availability"}</dt>
              <dd>
                {detail.busy
                  ? spanish
                    ? "Ocupado"
                    : "Busy"
                  : spanish
                    ? "Libre"
                    : "Free"}
              </dd>
            </>
          )}
        </>
      ) : (
        <>
          <dt>{compact ? (spanish ? "Zona horaria" : "Time zone") : t.zone}</dt>
          <dd>{detail.timeZone}</dd>
          <dt>{t.date}</dt>
          <dd>
            <ProposalTime
              value={detail.startsAt}
              zone={detail.timeZone}
              locale={locale}
            />
          </dd>
          {detail.endsAt && (
            <>
              <dt>{t.end}</dt>
              <dd>
                <ProposalTime
                  value={detail.endsAt}
                  zone={detail.timeZone}
                  locale={locale}
                />
              </dd>
            </>
          )}
        </>
      )}
      <dt>
        {compact ? (spanish ? "Visibilidad" : "Visibility") : t.visibility}
      </dt>
      <dd>
        {detail.visibility === "PRIVATE"
          ? t.private
          : detail.visibility === "SHARED"
            ? t.shared
            : detail.visibility}
      </dd>
      <dt>{t.priority}</dt>
      <dd>{detail.priority === "NORMAL" ? "Normal" : detail.priority}</dd>
      <dt>{t.mode}</dt>
      <dd>
        {detail.modality === "VIRTUAL"
          ? "Virtual"
          : detail.modality === "IN_PERSON"
            ? spanish
              ? "Presencial"
              : "In person"
            : detail.modality === "PHONE"
              ? spanish
                ? "Teléfono"
                : "Phone"
              : detail.modality}
      </dd>
      <dt>{t.place}</dt>
      <dd>{detail.place}</dd>
      <dt>{t.reason}</dt>
      <dd>{detail.reason}</dd>
      {detail.address && (
        <>
          <dt>{t.address}</dt>
          <dd>{detail.address}</dd>
        </>
      )}
    </dl>
  );
}

const voiceCopy = {
  "es-MX": {
    start: "Grabar instrucción",
    stop: "Terminar grabación",
    abort: "Cancelar audio",
    recording: "Micrófono activo",
    processing: "Transcribiendo…",
    review: "Revisa y corrige la transcripción antes de enviarla.",
    transcript: "Transcripción",
    send: "Interpretar transcripción",
    error: "No se pudo grabar o transcribir. Puedes escribir la instrucción.",
  },
  "en-US": {
    start: "Record instruction",
    stop: "Finish recording",
    abort: "Cancel audio",
    recording: "Microphone active",
    processing: "Transcribing…",
    review: "Review and edit the transcript before sending it.",
    transcript: "Transcript",
    send: "Interpret transcript",
    error: "Could not record or transcribe. You can type the instruction.",
  },
} as const;

function BusyIntervals({
  answer,
  locale,
}: {
  answer: BusyAnswer;
  locale: Locale;
}) {
  const spanish = locale === "es-MX";
  const format = new Intl.DateTimeFormat(locale, {
    timeZone: answer.timeZone,
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "shortOffset",
  });
  return (
    <article>
      <h3>
        {spanish
          ? "Ocupación de agenda delegada"
          : "Delegated calendar busy times"}{" "}
        · {answer.date}
      </h3>
      <p>{answer.timeZone}</p>
      {answer.allDayBusy && (
        <p>{spanish ? "Ocupada todo el día" : "Busy all day"}</p>
      )}
      {!answer.allDayBusy && answer.intervals.length > 0 && (
        <ul>
          {answer.intervals.map((range, i) => (
            <li key={i}>
              {format.format(new Date(range.startsAt))} –{" "}
              {format.format(new Date(range.endsAt))}
            </li>
          ))}
        </ul>
      )}
      <p role="status">
        {spanish
          ? "Información parcial. Los horarios que no aparecen podrían estar ocupados."
          : "Partial results. Other times may also be busy."}
      </p>
    </article>
  );
}

function DayAppointments({
  answer,
  locale,
}: {
  answer: DayAnswer;
  locale: Locale;
}) {
  const spanish = locale === "es-MX";
  const priorities = spanish
    ? { LOW: "baja", NORMAL: "normal", HIGH: "alta", URGENT: "urgente" }
    : { LOW: "low", NORMAL: "normal", HIGH: "high", URGENT: "urgent" };
  const dateFormatter = new Intl.DateTimeFormat(locale, {
    dateStyle: "full",
    timeZone: "UTC",
  });
  const formatDay = (value: string) =>
    dateFormatter.format(new Date(value + "T12:00:00Z"));
  const date = formatDay(answer.date);
  const range = !!answer.throughDate && answer.throughDate !== answer.date;
  const instant = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    ...(range ? { year: "numeric" as const } : {}),
    hour: "numeric",
    minute: "2-digit",
    timeZone: answer.timeZone,
  });
  function when(item: DayAnswer["items"][number]) {
    if (
      item.kind === "ALL_DAY" ||
      item.kind === "DATE_ONLY" ||
      !item.startsAt
    ) {
      const label =
        item.kind === "ALL_DAY"
          ? spanish
            ? "Todo el día"
            : "All day"
          : spanish
            ? "Sin hora"
            : "No time set";
      if (!range || !item.startDate) return label;
      return (
        label +
        " · " +
        formatDay(item.startDate) +
        (item.endDate
          ? (spanish ? " hasta " : " until ") +
            formatDay(item.endDate) +
            (spanish ? " (exclusivo)" : " (exclusive)")
          : "")
      );
    }
    const start = instant.format(new Date(item.startsAt));
    return item.endsAt
      ? start + " – " + instant.format(new Date(item.endsAt))
      : start;
  }
  return (
    <article>
      <h3>
        {spanish ? "Mi agenda" : "My calendar"} · {date}
        {range && answer.throughDate
          ? " – " + formatDay(answer.throughDate)
          : ""}
      </h3>
      {answer.titleText && (
        <p>
          {spanish ? "Título exacto" : "Exact title"} · {answer.titleText}
        </p>
      )}
      {answer.priority && (
        <p>
          {spanish ? "Prioridad" : "Priority"} · {priorities[answer.priority]}
        </p>
      )}
      <p>{answer.timeZone}</p>
      {answer.items.length ? (
        <ul>
          {answer.items.map((item, index) => (
            <li key={index}>
              <strong>{item.title}</strong> · {when(item)}
            </li>
          ))}
        </ul>
      ) : (
        <p>
          {spanish
            ? "La consulta no devolvió citas."
            : "The search returned no appointments."}
        </p>
      )}
      {answer.partial && (
        <p role="status">
          {spanish
            ? "Vista parcial. Revisa el calendario para ver más citas y repeticiones."
            : "Partial results. Check the calendar for additional and repeating appointments."}
        </p>
      )}
    </article>
  );
}

function pendingSearch(text: string) {
  const title = String.raw`(?:tituladas|con\s+el\s+t[ií]tulo)\s+(?:"([^"«»“”;\r\n]+)"|«([^"«»“”;\r\n]+)»|“([^"«»“”;\r\n]+)”)`;
  const priority = String.raw`con\s+prioridad\s+(?:baja|normal|alta|urgente)`;
  const search = new RegExp(
    String.raw`^(¿?\s*(?:busca\s+mis|consulta\s+mis|tengo)\s+citas)\s+(?:${title}(?:\s+${priority})?|${priority})([?.!]?)$`,
    "iu",
  ).exec(text);
  if (!search) return null;
  const literal = search[2] ?? search[3] ?? search[4];
  if (literal && (literal.trim() !== literal || literal.length > 256))
    return null;
  const prefix = search[1];
  if (/busca/iu.test(prefix)) {
    if (!literal || /\s+con\s+prioridad\s+\w+[?.!]?$/iu.test(text)) return null;
    return (day: string) =>
      text.replace(/[?.!]?$/u, "") + " el " + day + search[5];
  }
  return (day: string) =>
    prefix +
    (/consulta/iu.test(prefix) ? " del " : " el ") +
    day +
    text.slice(prefix.length);
}

function FollowUp({
  text: originalText,
  locale,
  questions,
  onApply,
}: {
  text: string;
  locale: Locale;
  questions: readonly string[];
  onApply: (command: string) => void;
}) {
  const text = originalText.trim();
  const prefix =
    "(?:por favor,?\\s+)?(?:cancel(?:a|ar)|marca\\s+como\\s+(?:realizada|completada)|da\\s+por\\s+realizada|completa)\\s+(?:la|mi)\\s+(?:cita|reunión)";
  const missing = new RegExp("^(?:" + prefix + ")[.!]?$", "iu").test(text);
  const dictated = new RegExp(
    "^(" + prefix + ") titulada ([\\p{L}\\p{M}]+(?: [\\p{L}\\p{M}]+)*)$",
    "iu",
  ).exec(text);
  // Only isolate a plain title when the rest cannot resemble another command,
  // role, date, time, or instruction connector. Ambiguity stays with the user.
  const extra =
    /(?:^|\s)(?:y|o|ni|no|nunca|sin|luego|despu[eé]s|tambi[eé]n|que|para|por|con|en|a|de|del|el|al|desde|hasta|hoy|ma[ñn]ana|ayer|pasado|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|cero|una?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|hora|horas|minuto|minutos|mediod[ií]a|medianoche|tarde|noche|motivo|lugar|modalidad|direcci[oó]n|cancela|cancelar|completa|marca|crea|agenda|programa|cambia|mueve|reagenda|consulta|elimina|borra|haz|realiza|env[ií]a|manda|compra|reserva|dime|revisa|modifica|actualiza|llama)(?=\s|$)/iu;
  const extracted = dictated && !extra.test(dictated[2]) ? dictated : null;
  const [answer, setAnswer] = useState(extracted?.[2] ?? "");
  const spanish = locale === "es-MX";
  const day =
    /^¿?\s*(?:qu[eé]\s+(?:tengo(?:\s+(?:en\s+mi\s+agenda|agendado|programado))?|citas\s+tengo|hay\s+en\s+mi\s+agenda)|tengo\s+citas|dime\s+qu[eé]\s+citas\s+tengo|cu[aá]les\s+son\s+mis\s+citas|c[oó]mo\s+(?:est[aá]\s+mi\s+agenda|tengo\s+la\s+agenda)|(?:mu[eé]strame|consulta|ens[eé][ñn]ame|ver|quiero\s+ver)\s+(?:mi\s+agenda|mis\s+citas)|consulta\s+(?:la\s+)?disponibilidad)\s*[?.!]?$/iu.test(
      text,
    );
  const search = pendingSearch(text);
  const needsDate = day || !!search;
  if (questions.includes(CIVIL_TITLE_QUESTION) && civilTitleText(originalText))
    return (
      <NluCivilTitleClarification
        key={originalText}
        text={originalText}
        locale={locale}
        onApply={onApply}
      />
    );
  if (ambiguousWeekday(text))
    return (
      <NluWeekdayClarification
        key={text}
        text={text}
        locale={locale}
        onApply={onApply}
      />
    );
  if (ambiguousClock(text))
    return (
      <NluClockClarification
        key={text}
        text={text}
        locale={locale}
        onApply={onApply}
      />
    );
  if (!needsDate && !missing && !extracted)
    return <NluCreationDraft text={text} locale={locale} onApply={onApply} />;
  const title = answer.trim();
  const base = (extracted?.[1] ?? text).replace(/[.!?]$/u, "").trimEnd();
  const command = search
    ? search(answer)
    : day
      ? base +
        (/^¿?\s*(?:consulta|mu[eé]strame|ens[eé][ñn]ame|ver|quiero\s+ver|cu[aá]les\s+son)/iu.test(
          base,
        )
          ? " del "
          : " el ") +
        answer +
        (text.endsWith("?") ? "?" : "")
      : base + " «" + title + "»";
  const ready =
    (needsDate
      ? /^\d{4}-\d{2}-\d{2}$/.test(answer)
      : !!title && !/["«»“”;\r\n]/.test(answer)) &&
    Array.from(command).length <= 512;
  return (
    <fieldset>
      <legend>
        {spanish ? "Completar instrucción" : "Complete instruction"}
      </legend>
      <label>
        {needsDate
          ? spanish
            ? "Fecha de consulta"
            : "Date to check"
          : spanish
            ? "Título exacto"
            : "Exact title"}
        <input
          type={needsDate ? "date" : "text"}
          maxLength={450}
          value={answer}
          onChange={(event) => setAnswer(event.target.value)}
        />
      </label>
      {ready && <p>{command}</p>}
      <button type="button" disabled={!ready} onClick={() => onApply(command)}>
        {spanish ? "Usar instrucción completa" : "Use complete instruction"}
      </button>
    </fieldset>
  );
}

function validSteps(
  value: unknown,
  text: string,
): value is readonly ClarificationStep[] {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > 5 ||
    Array.from(text).length > 512
  )
    return false;
  const seen = new Set<number>();
  let end = 0;
  let previousStep = -1;
  return value.every((item) => {
    if (
      !item ||
      typeof item !== "object" ||
      !Number.isSafeInteger(item.step) ||
      item.step < 0 ||
      item.step > 4 ||
      seen.has(item.step) ||
      item.step <= previousStep ||
      !Number.isSafeInteger(item.start) ||
      !Number.isSafeInteger(item.end) ||
      item.start < end ||
      item.start < 0 ||
      item.end <= item.start ||
      item.end > Array.from(text).length ||
      !Array.isArray(item.questions) ||
      !item.questions.length ||
      item.questions.some(
        (question: unknown) => typeof question !== "string" || !question.trim(),
      )
    )
      return false;
    seen.add(item.step);
    end = item.end;
    previousStep = item.step;
    return true;
  });
}

function MultiFollowUp({
  text,
  steps,
  locale,
  onApply,
}: {
  text: string;
  steps: readonly ClarificationStep[];
  locale: Locale;
  onApply: (text: string) => void;
}) {
  const points = Array.from(text);
  const [values, setValues] = useState(() =>
    steps.map((item) => points.slice(item.start, item.end).join("")),
  );
  const spanish = locale === "es-MX";
  let cursor = 0;
  let assembled = "";
  steps.forEach((item, index) => {
    assembled += points.slice(cursor, item.start).join("") + values[index];
    cursor = item.end;
  });
  assembled += points.slice(cursor).join("");
  const changed = assembled !== text;
  const ready =
    changed &&
    values.every((value) => !!value.trim()) &&
    !/[\r\n]/u.test(assembled) &&
    Array.from(assembled).length <= 512;
  const update = (index: number, value: string) =>
    setValues((old) => old.map((entry, i) => (i === index ? value : entry)));
  return (
    <section
      aria-label={spanish ? "Aclarar instrucciones" : "Clarify instructions"}
    >
      {steps.map((item, index) => (
        <article key={item.step}>
          <h3>
            {spanish ? "Instrucción" : "Instruction"} {item.step + 1}
          </h3>
          <p>
            <mark>{points.slice(item.start, item.end).join("")}</mark>
          </p>
          {item.questions.map((question, i) => (
            <p key={i}>{question}</p>
          ))}
          <label>
            {spanish
              ? `Editar instrucción ${item.step + 1}`
              : `Edit instruction ${item.step + 1}`}
            <textarea
              maxLength={1024}
              value={values[index]}
              onChange={(event) => update(index, event.target.value)}
            />
          </label>
          <FollowUp
            key={item.step + ":" + values[index]}
            text={values[index].trim()}
            locale={locale}
            questions={item.questions}
            onApply={(command) => {
              const before = values[index].match(/^\s*/u)?.[0] ?? "";
              const after = values[index].match(/\s*$/u)?.[0] ?? "";
              update(index, before + command + after);
            }}
          />
        </article>
      ))}
      {ready && <p>{assembled}</p>}
      <button
        type="button"
        disabled={!ready}
        onClick={() => {
          if (ready) onApply(assembled);
        }}
      >
        {spanish ? "Aplicar cambios al mensaje" : "Apply changes to message"}
      </button>
    </section>
  );
}

export function NluConversation({
  transport,
  sessionKey,
  defaultZone = "",
  interaction = "guided",
  active = true,
  locale,
  onClose,
  onApplied,
  onUnauthorized,
}: {
  transport: NluTransport;
  sessionKey: string;
  defaultZone?: string;
  interaction?: "chat" | "guided";
  active?: boolean;
  locale: Locale;
  onClose: () => void;
  onApplied?: () => void;
  onUnauthorized: () => void;
}) {
  const t = copy[locale];
  const voiceText = voiceCopy[locale];
  const feedbackText = feedbackCopy[locale];
  const [text, setText] = useState("");
  const es = locale === "es-MX";
  const chat = interaction === "chat";
  const history = useChatHistory(chat, sessionKey, onUnauthorized);
  const [turns, setTurns] = useState<
    {
      message: string;
      reply: string;
      clarification?: boolean;
      voice?: boolean;
    }[]
  >([]);
  const [options, setOptions] = useState(false);
  const [micPrompt, setMicPrompt] = useState(false);
  const reply = (value: string, clarification = false) =>
    setTurns((previous) =>
      previous.map((turn, index) =>
        index === previous.length - 1
          ? { ...turn, reply: value, clarification }
          : turn,
      ),
    );
  const chatEnd = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (turns.length || history.messages.length)
      chatEnd.current?.scrollIntoView({ block: "nearest" });
  }, [turns, history.messages]);
  const [guidedZone, setZone] = useState(defaultZone);
  const zone = chat ? defaultZone : guidedZone;
  const [visibility, setVisibility] = useState<"" | "PRIVATE" | "SHARED">(
    chat ? "PRIVATE" : "",
  );
  const [clarify, setClarify] = useState(false);
  const [stepClarification, setStepClarification] = useState<{
    text: string;
    steps: readonly ClarificationStep[];
  }>();
  const instruction = useRef<HTMLTextAreaElement>(null);
  const [answers, setAnswers] = useState<readonly ReadAnswer[]>([]);
  const [views, setViews] = useState<readonly NluView[]>([]);
  const [questions, setQuestions] = useState<readonly string[]>([]);
  const [overlap, setOverlap] = useState<Record<string, string>>({});
  const [alternatives, setAlternatives] = useState<
    Record<string, readonly string[]>
  >({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [feedback, setFeedback] = useState<
    "ready" | "sending" | "recorded" | "unavailable"
  >();
  const feedbackScope = useRef(0);
  const [now, setNow] = useState(Date.now());
  const controller = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const [transcriptRevision, setTranscriptRevision] = useState<number>();
  const [voicePhase, setVoicePhase] = useState<
    "permission" | "recording" | "transcribing"
  >();
  const [liveTranscript, setLiveTranscript] = useState("");
  const stopCapture = useRef<(() => void) | undefined>(undefined);
  const proposalSource = useRef<"text" | "voice">("text");
  const textContinuation = useRef<string | undefined>(undefined);
  const [session, setSession] = useState<CallSession>("IDLE");
  const call =
    session === "CONNECTING" ||
    session === "ACTIVE" ||
    session === "RECONNECTING";
  const [phase, setPhase] = useState<CallState>("LISTENING");
  const sessionId = useRef(0);
  const wavNext = useRef(false);
  const [pending, setPending] = useState<{
    id: number;
    turn: number;
    message: string;
    revision: number;
    controls?: Controls;
  }>();
  const consumed = useRef(-1);
  const reconnect = useRef<number | undefined>(undefined);
  const [guidedRevision, setGuidedRevision] = useState<number>();
  function endSession() {
    sessionId.current++;
    wavNext.current = false;
    if (reconnect.current !== undefined) {
      window.clearTimeout(reconnect.current);
      reconnect.current = undefined;
    }
    setPending(undefined);
    setGuidedRevision(undefined);
    setSession((previous) => (previous === "IDLE" ? "IDLE" : "ENDING"));
  }
  useEffect(() => {
    if (session === "ENDING") setSession("ENDED");
  }, [session]);
  const [callMuted, setCallMuted] = useState(false);
  const callStart = useRef(0);
  const [clarifyVoice, setClarifyVoice] = useState(false);
  useEffect(() => {
    if (!micPrompt) return;
    const frame = window.requestAnimationFrame(() =>
      instruction.current
        ?.closest("form")
        ?.scrollIntoView({ block: "nearest" }),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [micPrompt]);
  const [privacy, setPrivacy] = useState<VoicePreferences>();
  const [privacyKey, setPrivacyKey] = useState(0);
  const privacyRevision = useRef<number | undefined>(undefined);
  const [playback, setPlayback] = useState<Playback>("idle");
  const [callReceipt, setCallReceipt] = useState<VoiceNotice>();
  const [listenNext, setListenNext] = useState(false);
  const line = useRef<VoiceCall | undefined>(undefined);
  const [speaker] = useState(() =>
    createLocalVoiceFeedback((state) => {
      line.current?.playback(state === "playing" || state === "paused");
      setPlayback(state);
    }),
  );
  function hangUp() {
    const current = line.current;
    line.current = undefined;
    current?.close();
  }
  function reconnectLine() {
    const id = sessionId.current;
    if (reconnect.current !== undefined) {
      window.clearTimeout(reconnect.current);
      reconnect.current = undefined;
    }
    generation.current++;
    controller.current?.abort();
    hangUp();
    setPending(undefined);
    setSession("RECONNECTING");
    setPhase("RECOVERING");
    setBusy(false);
    setVoicePhase(undefined);
    setLiveTranscript("");
    setListenNext(false);
    reconnect.current = window.setTimeout(() => {
      reconnect.current = undefined;
      if (id !== sessionId.current || document.visibilityState !== "visible")
        return;
      if (navigator.onLine === false) return;
      setSession("ACTIVE");
      setListenNext(true);
    }, callDefaults.retryMs);
  }
  async function openLine() {
    const id = sessionId.current;
    const current = new VoiceCall(
      speaker.stop,
      () => {
        if (line.current === current && id === sessionId.current)
          reconnectLine();
      },
      {},
      (next) => {
        if (line.current === current && id === sessionId.current)
          setPhase(next);
      },
    );
    line.current = current;
    try {
      await current.connect();
      if (line.current === current) setPhase("LISTENING");
      return current;
    } catch (error) {
      if (line.current === current) hangUp();
      throw error;
    }
  }
  useEffect(() => {
    if (!call || callMuted) hangUp();
    if (!call) return;
    const online = () => {
      if (session === "RECONNECTING") reconnectLine();
    };
    window.addEventListener("offline", reconnectLine);
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("offline", reconnectLine);
      window.removeEventListener("online", online);
    };
  }, [session, callMuted]);
  useEffect(() => {
    if (callReceipt === undefined) return;
    setCallReceipt(undefined);
    if (active && call && privacy && document.visibilityState === "visible") {
      reply(notices[callReceipt]);
      setNotice("");
      if (privacy.notices) speaker.play(callReceipt, privacy.rate);
      setListenNext(true);
    }
  }, [active, call, callReceipt, privacy, speaker]);
  function announce(notice: VoiceNotice, onSpoken?: () => void) {
    if (privacy?.notices && document.visibilityState === "visible")
      speaker.play(notice, privacy.rate, onSpoken);
  }

  const reset = (preserveTextContinuation = false) => {
    if (!preserveTextContinuation) textContinuation.current = undefined;
    feedbackScope.current++;
    generation.current++;
    hangUp();
    speaker.stop();
    setPlayback("idle");
    controller.current?.abort();
    controller.current = null;
    stopCapture.current = undefined;
    transport.close();
    privacyRevision.current = undefined;
    endSession();
    setCallMuted(false);
    setListenNext(false);
    setCallReceipt(undefined);
    setPending(undefined);
    setClarifyVoice(false);
    setTranscriptRevision(undefined);
    setVoicePhase(undefined);
    setLiveTranscript("");
    setMicPrompt(false);
    setClarify(false);
    setStepClarification(undefined);
    setViews([]);
    setAnswers([]);
    setQuestions([]);
    setOverlap({});
    setAlternatives({});
    setBusy(false);
    setNotice("");
    setFeedback(undefined);
  };
  useEffect(() => {
    const clearScope = () => {
      setTurns([]);
      setOptions(false);
      reset();
      setText("");
      setZone(defaultZone);
      setVisibility(chat ? "PRIVATE" : "");
      setPrivacy(undefined);
      setPrivacyKey((value) => value + 1);
    };
    clearScope();
    const hidden = () => {
      if (document.visibilityState !== "visible") clearScope();
    };
    document.addEventListener("visibilitychange", hidden);
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      feedbackScope.current++;
      sessionId.current++;
      if (reconnect.current !== undefined) {
        window.clearTimeout(reconnect.current);
        reconnect.current = undefined;
      }
      generation.current++;
      hangUp();
      speaker.stop();
      controller.current?.abort();
      transport.close();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [transport, sessionKey, chat]);
  useEffect(() => {
    setZone(defaultZone);
  }, [defaultZone]);
  useEffect(() => {
    if (!active) {
      setMicPrompt(false);
      setOptions(false);
      if (
        call ||
        voicePhase ||
        transcriptRevision !== undefined ||
        proposalSource.current === "voice"
      ) {
        reset();
        setText("");
      }
    }
  }, [active]);
  async function record(choice = privacy, asCall = false, interrupt = false) {
    const voice = transport.voice;
    if (
      !active ||
      !voice ||
      (!interrupt && busy) ||
      !choice ||
      (!interrupt && chat && text.trim()) ||
      document.visibilityState !== "visible"
    )
      return;
    const continuing = asCall && (call || interrupt);
    if (interrupt) {
      controller.current?.abort();
      setPending(undefined);
      setTranscriptRevision(undefined);
      setCallReceipt(undefined);
      setLiveTranscript("");
    }
    if (continuing) {
      setListenNext(false);
    } else {
      reset();
      if (asCall) {
        setSession("CONNECTING");
        setPhase("LISTENING");
      }
      callStart.current = turns.length;
    }
    if (choice.notices) {
      // Edge populates the local voice list asynchronously on first access.
      try {
        window.speechSynthesis?.getVoices();
      } catch {
        setPlayback("unavailable");
      }
    }
    setOptions(false);
    if (!asCall) setText("");
    const token = ++generation.current;
    const abort = new AbortController();
    controller.current = abort;
    const id = sessionId.current;
    const isCurrent = () =>
      id === sessionId.current &&
      token === generation.current &&
      !abort.signal.aborted;
    setBusy(true);
    setVoicePhase("permission");
    let keepSession = false;
    let live: LiveCapture | undefined;
    try {
      // Acquire the device from the gesture, but attach no stream consumer until consent is current.
      const session = asCall ? (line.current ?? (await openLine())) : undefined;
      if (!isCurrent()) return;
      const authorize = async () => {
        const access = asCall
          ? await voice.configure(
              { ...choice, handsFree: true },
              abort.signal,
              sessionKey,
            )
          : await voice.configure(choice, abort.signal);
        if (isCurrent() && access.status === "unauthorized") {
          reset();
          setPrivacy(undefined);
          onUnauthorized();
          return;
        }
        if (
          !isCurrent() ||
          access.status !== "configured" ||
          !Number.isSafeInteger(access.revision) ||
          access.revision <= 0 ||
          document.visibilityState !== "visible"
        )
          return;
        privacyRevision.current = access.revision;
        return access.revision;
      };
      // An aborted POST can still occupy the old channel on the server.
      // Attach listen() synchronously on interruption so that the new channel
      // receives the first syllable as soon as it is authorized.
      const revision = interrupt
        ? authorize().catch(() => undefined)
        : continuing && privacyRevision.current
          ? privacyRevision.current
          : await authorize();
      if (!isCurrent()) return;
      if (!revision || document.visibilityState !== "visible") {
        if (asCall && document.visibilityState === "visible") {
          setMicPrompt(true);
          setNotice(
            es
              ? "No se pudo conectar la llamada con Ari. Vuelve a intentarlo."
              : "Could not connect the call with Ari. Please try again.",
          );
        } else setNotice(voiceText.error);
        return;
      }
      let hypothesis = "";
      if (asCall) setSession("ACTIVE");
      // A failed stream has no replay buffer. Use WAV only for the next new utterance.
      if (asCall && wavNext.current) wavNext.current = false;
      else
        live = voice.beginLive?.(revision, abort.signal, (partial) => {
          if (isCurrent()) {
            hypothesis = partial;
            if (!asCall) setLiveTranscript(partial);
          }
        });
      const capture = session
        ? session.listen(
            abort.signal,
            live?.frame,
            () => hypothesis,
            () => {
              if (line.current === session) void record(choice, true, true);
            },
          )
        : await startWavCapture(abort.signal, false, live?.frame);
      // Await result even after disposal so the recorder's abort is observed.
      if (isCurrent()) {
        stopCapture.current = capture.stop;
        setVoicePhase("recording");
        if (asCall && views.length) setBusy(false);
      }
      const audio = await capture.result;
      if (!isCurrent()) return;
      stopCapture.current = undefined;
      if (asCall) {
        setBusy(true);
        setViews([]);
        setOverlap({});
        setAlternatives({});
      }
      setVoicePhase("transcribing");
      const currentRevision = await revision;
      if (!isCurrent()) return;
      const result = !currentRevision
        ? undefined
        : live
          ? await live.finish()
          : await voice.transcribe(audio, abort.signal, currentRevision);
      if (!isCurrent()) return;
      if (
        result?.status === "review_required" &&
        typeof result.text === "string" &&
        typeof result.revision === "number" &&
        Number.isSafeInteger(result.revision) &&
        result.revision > 0
      ) {
        keepSession = true;
        if (asCall) {
          const message = result.text.trim();
          if (!canInterpretSpeech(message, hypothesis, result.confidence)) {
            resumeListening(
              message
                ? es
                  ? "Sigo escuchando. ¿Puedes repetir la frase?"
                  : "Still listening. Could you repeat that?"
                : "",
            );
          } else {
            setPending({
              id: sessionId.current,
              turn: token,
              message,
              revision: result.revision,
            });
          }
        } else {
          setText(result.text);
          setTranscriptRevision(result.revision);
          if (choice.notices && document.visibilityState === "visible")
            speaker.play("review", choice.rate);
        }
      } else if (asCall && result?.status !== "unauthorized") {
        keepSession = true;
        const unavailable = !result || result.status === "unavailable";
        wavNext.current = !!live && unavailable;
        // A restarted service no longer knows this channel. Reauthorize
        // before the next utterance, without replaying any failed audio.
        if (unavailable) privacyRevision.current = undefined;
        resumeListening(
          unavailable
            ? es
              ? "Falló el reconocimiento de voz. Sigo escuchando."
              : "Speech recognition failed. Still listening."
            : "",
        );
      } else {
        setNotice(voiceText.error);
        if (result?.status === "unauthorized") onUnauthorized();
      }
      function resumeListening(hint: string) {
        // No TTS here: residual speaker audio could trigger another empty turn.
        session?.recover();
        setNotice(hint);
        setListenNext(true);
      }
    } catch (error) {
      if (isCurrent()) {
        if (
          asCall &&
          privacyRevision.current &&
          !(error instanceof DOMException && error.name === "NotAllowedError")
        ) {
          keepSession = true;
          reconnectLine();
        } else if (
          error instanceof DOMException &&
          error.name === "NotAllowedError"
        ) {
          setNotice(
            es
              ? "Permite el acceso al micrófono en el navegador y vuelve a iniciar la llamada."
              : "Allow microphone access in your browser and try again.",
          );
        } else setNotice(voiceText.error);
      }
    } finally {
      live?.cancel();
      if (isCurrent()) {
        if (asCall && !keepSession) {
          hangUp();
          endSession();
          setPrivacy(undefined);
          privacyRevision.current = undefined;
          transport.close();
        }
        setVoicePhase(undefined);
        setLiveTranscript("");
        setBusy(false);
        stopCapture.current = undefined;
      }
    }
  }

  // Guided questions share the line but register their own turn.
  useEffect(() => {
    if (
      !active ||
      !call ||
      session !== "ACTIVE" ||
      pending ||
      !listenNext ||
      callMuted ||
      busy ||
      history.loading ||
      !privacy ||
      clarify ||
      stepClarification ||
      text.trim() ||
      transcriptRevision !== undefined
    )
      return;
    void record(privacy, true);
  }, [
    active,
    call,
    session,
    pending,
    listenNext,
    callMuted,
    busy,
    history.loading,
    privacy,
    views.length,
    clarify,
    stepClarification,
    text,
    transcriptRevision,
  ]);

  // Call transcripts never enter the editable dictation buffer.
  useEffect(() => {
    if (
      !pending ||
      session !== "ACTIVE" ||
      busy ||
      history.loading ||
      pending.id !== sessionId.current ||
      pending.turn !== generation.current ||
      consumed.current === pending.turn
    )
      return;
    consumed.current = pending.turn;
    setPending(undefined);
    void prepare(pending.message, pending.revision, pending.controls);
  }, [pending, session, busy, history.loading]);

  async function prepare(
    message: string,
    revision = transcriptRevision,
    revisedControls?: Controls,
  ) {
    if (busy || history.loading) return;
    if (!message.trim()) {
      if (chat) return;
      setNotice(t.unavailable);
      return;
    }
    const current = views.length === 1 ? views[0] : undefined;
    const draft = current?.fields;
    if (
      chat &&
      revision === undefined &&
      !revisedControls &&
      proposalSource.current === "text" &&
      current?.scope === "OWN" &&
      current.action === "CREATE_EVENT" &&
      current.expiresAt > Date.now() &&
      supportedView(current) &&
      draft &&
      "startsAt" in draft &&
      (draft.visibility === "PRIVATE" || draft.visibility === "SHARED")
    ) {
      const updated = reviseAriTime(draft, message);
      if (updated) {
        await chooseAlternative(current, undefined, updated);
        return;
      }
    }
    setOptions(false);
    if (revision === undefined || chat) {
      setTurns((previous) => [
        ...previous,
        { message: message.trim(), reply: "", voice: revision !== undefined },
      ]);
      setText("");
      if (chat) instruction.current?.focus();
    }
    const voice = transport.voice;
    const continuationId =
      revision === undefined ? textContinuation.current : undefined;
    if (revision === undefined) reset(true);
    else {
      if (!voice || !privacy) return;
      speaker.stop();
      if (call) {
        line.current?.processing();
        setGuidedRevision(undefined);
      }
      setTranscriptRevision(undefined);
      setText("");
      setClarify(false);
      setStepClarification(undefined);
      setQuestions([]);
      setNotice("");
    }
    const token = ++generation.current;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    try {
      const controls: Controls =
        revisedControls ??
        (zone.trim() || visibility
          ? Array.from({ length: 5 }, () => ({
              ...(zone.trim() ? { timeZone: zone.trim() } : {}),
              ...(visibility ? { visibility } : {}),
            }))
          : []);
      const result =
        revision !== undefined && voice
          ? await voice.prepare(
              { revision, text: message.trim(), controls },
              abort.signal,
            )
          : await transport.prepare(
              {
                text: message,
                controls,
                ...(chat ? { conversationId: history.active } : {}),
                ...(continuationId ? { continuationId } : {}),
              },
              abort.signal,
            );
      if (token !== generation.current || abort.signal.aborted) return;
      if (revision !== undefined) line.current?.settled();
      if (revision === undefined) {
        if (
          chat &&
          result.status !== "unauthorized" &&
          result.status !== "unavailable"
        )
          history.recorded(
            "conversationId" in result ? result.conversationId : null,
          );
        textContinuation.current =
          result.status === "clarification_required" &&
          typeof result.continuationId === "string" &&
          jobIdPattern.test(result.continuationId)
            ? result.continuationId
            : undefined;
      }
      if (result.status === "unauthorized") {
        reset();
        setPrivacy(undefined);
        setPrivacyKey((value) => value + 1);
        onUnauthorized();
        return;
      }
      if (
        revision === undefined &&
        transport.feedback &&
        result.status !== "unavailable"
      )
        setFeedback("ready");
      if (
        !call &&
        revision !== undefined &&
        !(
          chat &&
          ((result.status === "clarification_required" &&
            visitDraft(message, result.questions)) ||
            (result.status === "review" &&
              result.views.length === 1 &&
              !result.answers?.length &&
              result.views[0].scope === "OWN" &&
              result.views[0].action === "CREATE_EVENT" &&
              voice?.confirm))
        )
      ) {
        announce(
          result.status === "review"
            ? result.views.length
              ? "proposal"
              : "answer"
            : result.status === "unavailable" || result.status === "unsupported"
              ? result.status
              : "clarify",
        );
      }
      if (call && revision !== undefined && privacy) {
        if (
          result.status === "clarification_required" &&
          visitDraft(message, result.questions) &&
          "transcriptRevision" in result &&
          typeof result.transcriptRevision === "number" &&
          Number.isSafeInteger(result.transcriptRevision) &&
          result.transcriptRevision > revision
        ) {
          setGuidedRevision(result.transcriptRevision);
          setQuestions(result.questions);
          setClarify(true);
          return;
        }
        if (result.status !== "review") {
          const response =
            result.status === "unavailable"
              ? es
                ? "¿Puedes repetir la instrucción completa?"
                : "Could you repeat the full instruction?"
              : callReply(message, result.questions, es);
          reply(response);
          speaker.respond(response, privacy);
          setListenNext(true);
          return;
        }
      }
      if (result.status === "review") {
        proposalSource.current = revision === undefined ? "text" : "voice";
        const summary = result.views.length
          ? es
            ? result.views.length > 1
              ? "Revisa cada propuesta por separado antes de confirmar."
              : revisedControls
                ? "Actualicé el borrador. Revisa la fecha y la hora antes de confirmar."
                : "Preparé una propuesta. Revisa los datos antes de confirmarla."
            : "Review the proposal before confirming."
          : es
            ? "Consulté tu agenda."
            : "I checked your calendar.";
        const guided =
          call &&
          result.views.length === 1 &&
          !result.answers?.length &&
          result.views[0].scope === "OWN" &&
          result.views[0].action === "CREATE_EVENT" &&
          voice?.confirm;
        if (!guided && (revision === undefined || chat)) reply(summary);
        if (call && revision !== undefined && privacy && !guided) {
          speaker.respond(summary, privacy);
          setListenNext(true);
        }
        setAnswers(result.answers ?? []);
        setViews(result.views);
        setNow(Date.now());
      } else if (result.status === "unavailable") {
        setNotice(t.unavailable);
        if (revision === undefined) {
          if (chat) reply(t.unavailable);
          else setText(message);
        }
      } else {
        if (revision === undefined || chat) {
          reply(result.questions.join("\n"), true);
          if (!chat) setText(message);
        }
        setQuestions(result.questions);
        const next =
          "transcriptRevision" in result
            ? result.transcriptRevision
            : undefined;
        const sentText = revision !== undefined ? message.trim() : message;
        const hasSteps =
          result.status === "clarification_required" &&
          Object.prototype.hasOwnProperty.call(result, "steps");
        const canRestore =
          revision === undefined ||
          (typeof next === "number" &&
            Number.isSafeInteger(next) &&
            next > revision);
        if (
          hasSteps &&
          canRestore &&
          result.status === "clarification_required" &&
          validSteps(result.steps, sentText)
        )
          setStepClarification({ text: sentText, steps: result.steps });
        else setStepClarification(undefined);
        setClarify(result.status === "clarification_required" && !hasSteps);
        if (
          revision !== undefined &&
          typeof next === "number" &&
          Number.isSafeInteger(next) &&
          next > revision &&
          (result.status === "clarification_required" ||
            result.status === "split_required")
        ) {
          setText(sentText);
          setTranscriptRevision(next);
        }
      }
    } catch {
      if (token === generation.current && !abort.signal.aborted) {
        if (call && revision !== undefined && privacy) {
          const response = callReply(message, [], es);
          reply(response);
          speaker.respond(response, privacy);
          setListenNext(true);
        } else setNotice(t.unavailable);
        if (revision === undefined) {
          if (chat) reply(t.unavailable);
          else setText(message);
        }
      }
    } finally {
      if (token === generation.current) setBusy(false);
    }
  }
  // An explicit proposal action takes ownership of the current turn.
  // In particular, never interpret a new utterance as an implicit approval.
  function stopFreeTurn() {
    if (!call || voicePhase !== "recording") return;
    generation.current++;
    controller.current?.abort();
    setVoicePhase(undefined);
    stopCapture.current = undefined;
    setLiveTranscript("");
  }
  async function click(
    view: NluView,
    action: "confirm" | "discard" | "confirm-overlap",
    audio?: Blob,
    liveResult?: NluClickResult,
  ) {
    if (busy || !supportedView(view) || view.expiresAt <= Date.now()) return;
    stopFreeTurn();
    speaker.stop();
    const token = ++generation.current;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    try {
      const event: NluClick =
        action === "confirm-overlap"
          ? {
              action,
              proposalId: view.proposalId,
              confirmationToken: overlap[view.proposalId],
            }
          : { action, proposalId: view.proposalId };
      if (action === "confirm-overlap" && !overlap[view.proposalId]) return;
      const source =
        proposalSource.current === "voice" ? transport.voice : transport;
      if (!source) return;
      if (
        audio &&
        (!transport.voice?.confirm ||
          source !== transport.voice ||
          !privacyRevision.current ||
          action !== "confirm")
      )
        return;
      const result =
        liveResult ??
        (audio
          ? await transport.voice!.confirm!(
              audio,
              abort.signal,
              privacyRevision.current!,
              view.proposalId,
            )
          : await source.click(event, abort.signal));
      if (token !== generation.current || abort.signal.aborted) return;
      if (
        result.status === "review_required" &&
        typeof result.text === "string" &&
        result.text.length <= 1024 &&
        typeof result.revision === "number" &&
        Number.isSafeInteger(result.revision) &&
        result.revision > 0
      ) {
        setViews((previous) =>
          previous.filter((item) => item.proposalId !== view.proposalId),
        );
        const fields = view.fields;
        const revised =
          call &&
          fields &&
          "startsAt" in fields &&
          (fields.visibility === "PRIVATE" || fields.visibility === "SHARED")
            ? reviseAriTime(fields, result.text)
            : undefined;
        if (
          revised &&
          fields &&
          "startsAt" in fields &&
          (fields.visibility === "PRIVATE" || fields.visibility === "SHARED")
        ) {
          setPending({
            id: sessionId.current,
            turn: token,
            message: revised,
            revision: result.revision,
            controls: [
              { timeZone: fields.timeZone, visibility: fields.visibility },
            ],
          });
        } else if (call) {
          setListenNext(true);
        } else {
          setText(result.text);
          setTranscriptRevision(result.revision);
        }
        setNotice(
          es
            ? revised
              ? "Actualizando el horario de la propuesta."
              : "La propuesta anterior ya no está vigente. Completa los datos y prepara una propuesta nueva."
            : revised
              ? "Updating the proposed time."
              : "The previous proposal is no longer valid. Complete the details and prepare a new proposal.",
        );
      } else if (
        result.status === "overlap" &&
        typeof result.confirmationToken === "string" &&
        /^[0-9a-f]{64}$/.test(result.confirmationToken)
      ) {
        if (proposalSource.current === "voice") {
          if (call) {
            reply(notices.overlap);
            setListenNext(true);
          }
          announce("overlap");
        }
        const choices = result.alternatives
          ?.filter(
            (time) =>
              typeof time === "string" &&
              /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u.test(time),
          )
          .slice(0, 3);
        if (choices?.length)
          setAlternatives((previous) => ({
            ...previous,
            [view.proposalId]: choices,
          }));
        const confirmationToken = result.confirmationToken;
        setOverlap((previous) => ({
          ...previous,
          [view.proposalId]: confirmationToken,
        }));
      } else if (result.status === "unauthorized") {
        reset();
        setPrivacy(undefined);
        setPrivacyKey((v) => v + 1);
        onUnauthorized();
      } else if (
        result.status === "applied" ||
        result.status === "discarded" ||
        result.status === "created" ||
        result.status === "completed" ||
        result.status === "replayed"
      ) {
        if (result.status !== "discarded") {
          setAnswers([]);
          onApplied?.();
        }
        setViews((previous) =>
          previous.filter((item) => item.proposalId !== view.proposalId),
        );
        setOverlap((previous) => {
          const next = { ...previous };
          delete next[view.proposalId];
          return next;
        });
        if ((chat || proposalSource.current === "text") && views.length === 1)
          reply(
            result.status === "discarded"
              ? es
                ? "Descartaste la propuesta."
                : "You discarded the proposal."
              : es
                ? "Confirmaste el cambio."
                : "You confirmed the change.",
          );
        setNotice(result.status === "discarded" ? t.discarded : t.applied);
        if (proposalSource.current === "voice") {
          const receipt =
            result.status === "discarded"
              ? "discarded"
              : call && view.action === "CREATE_EVENT"
                ? "createdCall"
                : "applied";
          if (call && views.length === 1) setCallReceipt(receipt);
          else announce(receipt);
        }
      } else if (result.status === "repeat_phrase" && (audio || liveResult))
        setClarifyVoice(true);
      else if (result.status !== "repeat") setNotice(t.unavailable);
    } catch {
      if (token === generation.current && !abort.signal.aborted)
        setNotice(t.unavailable);
    } finally {
      if (token === generation.current) setBusy(false);
    }
  }
  const lastTurn = turns.at(-1);
  async function chooseAlternative(
    view: NluView,
    startsAt?: string,
    correction?: string,
  ) {
    const fields = view.fields;
    const choose = transport.voice?.chooseAlternative;
    const voiceProposal = proposalSource.current === "voice";
    if (
      busy ||
      view.expiresAt <= Date.now() ||
      (voiceProposal && (!choose || !startsAt || correction)) ||
      !fields ||
      !("startsAt" in fields) ||
      (fields.visibility !== "PRIVATE" && fields.visibility !== "SHARED")
    )
      return;
    const command = correction ?? reviseAriTime(fields, "", startsAt);
    if (!command) return;
    stopFreeTurn();
    const abort = new AbortController();
    controller.current = abort;
    const token = ++generation.current;
    setBusy(true);
    const result = voiceProposal
      ? await choose!(view.proposalId, startsAt!, abort.signal)
      : await transport.click(
          { action: "discard", proposalId: view.proposalId },
          abort.signal,
        );
    if (token !== generation.current || abort.signal.aborted) return;
    setBusy(false);
    if (
      voiceProposal
        ? result?.status !== "review_required" ||
          typeof result.revision !== "number" ||
          !Number.isSafeInteger(result.revision)
        : result?.status !== "discarded"
    ) {
      setNotice(
        es
          ? "Ese horario ya no se puede verificar."
          : "This time can no longer be verified.",
      );
      return;
    }
    setViews([]);
    setOverlap({});
    setAlternatives({});
    void prepare(command, voiceProposal ? result?.revision : undefined, [
      { timeZone: fields.timeZone, visibility: fields.visibility },
    ]);
  }
  const visit =
    chat &&
    clarify &&
    !busy &&
    !stepClarification &&
    lastTurn &&
    (!lastTurn.voice ||
      (call ? guidedRevision : transcriptRevision) !== undefined)
      ? visitDraft(lastTurn.message, questions)
      : null;
  const voiceTurn =
    chat && active && privacy && privacyRevision.current && transport.voice
      ? {
          transport: transport.voice,
          privacyRevision: privacyRevision.current,
          onRevision: call ? setGuidedRevision : setTranscriptRevision,
          respond: (value: string) => speaker.respond(value, privacy),
          call,
          muted: callMuted || session === "RECONNECTING",
          line: () => line.current ?? openLine(),
          speak: announce,
          stop: speaker.stop,
        }
      : undefined;
  const conversation = (
    <section
      className="auth-panel assistant-conversation"
      aria-labelledby="nlu-title"
    >
      <div className="assistant-heading">
        <div>
          <h2 id="nlu-title">
            {chat && (
              <>
                <img width="46" height="46" alt="" src={images.ari} />
                Ari ·{" "}
              </>
            )}
            {t.title}
          </h2>
        </div>
        <button
          type="button"
          onClick={() => {
            reset();
            setPrivacy(undefined);
            setPrivacyKey((v) => v + 1);
            setTurns([]);
            setText("");
            setZone("");
            setVisibility("");
            onClose();
          }}
        >
          {t.close}
        </button>
      </div>

      {chat && !call && <ChatTranscript history={history} locale={locale} />}
      {call && (
        <div className="ari-call-bar">
          <strong>{es ? "En llamada con Ari" : "On a call with Ari"}</strong>
          <span role="status" data-session={session} data-turn={phase}>
            {callMuted
              ? es
                ? "Micrófono silenciado"
                : "Microphone muted"
              : session === "CONNECTING"
                ? es
                  ? "Conectando el micrófono…"
                  : "Connecting microphone…"
                : session === "RECONNECTING"
                  ? es
                    ? "Reconectando…"
                    : "Reconnecting…"
                  : callLabels[phase][es ? 0 : 1]}
          </span>
          <button
            type="button"
            aria-pressed={callMuted}
            onClick={() => {
              if (voicePhase === "recording" || voicePhase === "permission") {
                setSession("ACTIVE");
                generation.current++;
                controller.current?.abort();
                stopCapture.current = undefined;
                setVoicePhase(undefined);
                setLiveTranscript("");
                setBusy(false);
                setListenNext(true);
              }
              if (!callMuted) hangUp();
              setCallMuted((value) => !value);
            }}
          >
            {callMuted
              ? es
                ? "Reactivar micrófono"
                : "Unmute microphone"
              : es
                ? "Silenciar micrófono"
                : "Mute microphone"}
          </button>
          <button
            type="button"
            onClick={() => {
              reset();
              setText("");
              setPrivacy(undefined);
              setPrivacyKey((v) => v + 1);
            }}
          >
            {es ? "Finalizar llamada" : "End call"}
          </button>
        </div>
      )}
      {!call && liveTranscript && (
        <p className="assistant-transcript-hint" aria-live="off">
          <strong>{es ? "Transcripción en vivo" : "Live transcript"}</strong>{" "}
          {liveTranscript}
        </p>
      )}
      {transport.voice &&
        (!chat ||
          options ||
          micPrompt ||
          (!!privacy && playback !== "idle")) && (
          <VoicePrivacyPanel
            compact={chat}
            inCall={call}
            startOnEnable={micPrompt}
            onCall={
              chat && !call && !text.trim() && !history.loading && !views.length
                ? (choice) => {
                    setPrivacy(choice);
                    void record(choice, true);
                  }
                : undefined
            }
            key={privacyKey}
            locale={locale}
            enabled={!!privacy}
            busy={busy}
            state={playback}
            control={(action) => speaker[action]()}
            onChange={(choice) => {
              if (!choice) {
                if (transcriptRevision !== undefined || voicePhase) setText("");
                reset();
                setPrivacyKey((v) => v + 1);
              }
              setPrivacy(choice);
              if (choice && micPrompt) void record(choice);
            }}
          />
        )}
      {transport.voice &&
        privacy &&
        !call &&
        (!chat || voicePhase || transcriptRevision !== undefined) && (
          <div className="assistant-recording">
            {!chat && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void record()}
              >
                {voiceText.start}
              </button>
            )}
            {!chat && voicePhase === "recording" && (
              <button type="button" onClick={() => stopCapture.current?.()}>
                {voiceText.stop}
              </button>
            )}
            {!call && (voicePhase || transcriptRevision !== undefined) && (
              <button
                type="button"
                onClick={() => {
                  reset();
                  setText("");
                }}
              >
                {voiceText.abort}
              </button>
            )}
            {voicePhase === "recording" && (
              <span role="status">{voiceText.recording}</span>
            )}
            {voicePhase === "transcribing" && (
              <span role="status">{voiceText.processing}</span>
            )}
          </div>
        )}
      {!call && !visit && transcriptRevision !== undefined && (
        <p className="assistant-transcript-hint" role="status">
          {voiceText.review}
        </p>
      )}
      {!history.loading &&
        !history.messages.length &&
        !turns.length &&
        !views.length &&
        !busy &&
        transcriptRevision === undefined &&
        !voicePhase && (
          <p className="assistant-welcome">
            {es
              ? "¿Qué quieres organizar hoy?"
              : "What would you like to organize today?"}
          </p>
        )}
      {turns.map((turn, index) =>
        call && index < callStart.current ? null : (
          <div className="assistant-turn" key={index}>
            <p className="assistant-user-message">
              {turn.voice && (
                <>
                  <Glyph name="mic" />
                  <span className="assistant-sr">
                    {es ? "Audio" : "Voice"}
                  </span>{" "}
                </>
              )}
              {turn.message}
            </p>
            {turn.reply &&
              (call ||
                (turn.voice && chat && !questions.length) ||
                (chat &&
                  (index < turns.length - 1 ||
                    (turn.clarification && !questions.length))) ||
                (views.length > 0 && !questions.length)) && (
                <p className="assistant-reply" role="status">
                  {turn.reply}
                </p>
              )}
          </div>
        ),
      )}
      {busy && !voicePhase && (
        <p role="status">
          <LoadingSkeleton shape="reply" />
          {t.loading}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {feedback && (
        <details className="assistant-feedback">
          <summary>{feedbackText.heading}</summary>
          {feedback === "recorded" ? (
            <p role="status">{feedbackText.sent}</p>
          ) : (
            feedback && (
              <form
                aria-label={feedbackText.heading}
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (!transport.feedback || busy || feedback === "sending")
                    return;
                  const choices = new FormData(event.currentTarget);
                  const rating = choices.get("rating");
                  if (rating !== "positive" && rating !== "negative") return;
                  const reason = choices.get("reason");
                  const token = feedbackScope.current;
                  setFeedback("sending");
                  const status = await transport
                    .feedback({
                      rating,
                      ...(reason === "accuracy" ||
                      reason === "completeness" ||
                      reason === "clarity"
                        ? { reason }
                        : {}),
                    })
                    .catch(() => "unavailable" as const);
                  if (feedbackScope.current !== token) return;
                  if (status === "unauthorized") {
                    reset();
                    onUnauthorized();
                    return;
                  }
                  setFeedback(status);
                }}
              >
                <fieldset disabled={busy || feedback === "sending"}>
                  <legend>{feedbackText.heading}</legend>
                  <p>{feedbackText.help}</p>
                  <label>
                    {feedbackText.rating}
                    <select name="rating" defaultValue="" required>
                      <option value="" disabled>
                        {t.select}
                      </option>
                      <option value="positive">{feedbackText.positive}</option>
                      <option value="negative">{feedbackText.negative}</option>
                    </select>
                  </label>
                  <label>
                    {feedbackText.reason}
                    <select name="reason" defaultValue="">
                      <option value="">{feedbackText.none}</option>
                      <option value="accuracy">{feedbackText.accuracy}</option>
                      <option value="completeness">
                        {feedbackText.completeness}
                      </option>
                      <option value="clarity">{feedbackText.clarity}</option>
                    </select>
                  </label>
                  <button type="submit">{feedbackText.send}</button>
                </fieldset>
                {feedback === "unavailable" && (
                  <p role="status">{feedbackText.unavailable}</p>
                )}
              </form>
            )
          )}
        </details>
      )}
      {visit && lastTurn && (
        <NluVisitClarification
          key={turns.length}
          draft={visit}
          voice={lastTurn.voice ? voiceTurn : undefined}
          locale={locale}
          onEdit={() => {
            speaker.stop();
            setClarify(false);
            setQuestions([]);
            setText(lastTurn.message);
            window.requestAnimationFrame(() => instruction.current?.focus());
          }}
          onReview={(command) =>
            void prepare(command, call ? guidedRevision : transcriptRevision)
          }
        />
      )}
      {!visit &&
        !stepClarification &&
        questions.map((question, index) => (
          <p className="assistant-question" role="status" key={index}>
            {question}
          </p>
        ))}
      {stepClarification && !busy && (
        <MultiFollowUp
          text={stepClarification.text}
          steps={stepClarification.steps}
          locale={locale}
          onApply={(command) => {
            if (transcriptRevision === undefined) reset(true);
            else {
              speaker.stop();
              setQuestions([]);
              setClarify(false);
              setStepClarification(undefined);
            }
            setText(command);
            instruction.current?.focus();
          }}
        />
      )}
      {!visit && clarify && !busy && (text || turns.length > 0) && (
        <FollowUp
          text={
            chat && transcriptRevision === undefined
              ? (turns[turns.length - 1]?.message ?? text)
              : text
          }
          locale={locale}
          questions={questions}
          onApply={(command) => {
            if (transcriptRevision === undefined) reset(true);
            else {
              setQuestions([]);
              setClarify(false);
            }
            setText(command);
            instruction.current?.focus();
          }}
        />
      )}
      {[...answers, ...views]
        .sort((a, b) => (a.step ?? 0) - (b.step ?? 0))
        .map((view) => {
          if ("intervals" in view)
            return (
              <BusyIntervals
                key={"busy-" + view.step}
                answer={view}
                locale={locale}
              />
            );
          if ("items" in view)
            return (
              <DayAppointments
                key={"day-" + view.step}
                answer={view}
                locale={locale}
              />
            );
          if (!supportedView(view))
            return (
              <article key={view.proposalId}>
                <p role="status">{t.unavailable}</p>
              </article>
            );
          const expired = view.expiresAt <= now;
          const detail =
            view.action === "CREATE_EVENT" ? view.fields : undefined;
          return (
            <article className="assistant-proposal" key={view.proposalId}>
              <h3>
                <span className={detail ? "assistant-sr" : undefined}>
                  {view.action === "CREATE_EVENT"
                    ? t.create
                    : view.action === "COMPLETE_EVENT"
                      ? t.complete
                      : t.cancel}
                  :{" "}
                </span>
                {view.action === "CREATE_EVENT" ? detail?.title : view.title}
              </h3>
              <p>{t.scope[view.scope]}</p>
              {detail ? (
                <CreationDetails
                  compact={chat}
                  detail={detail}
                  locale={locale}
                />
              ) : (
                <p>
                  {view.startsAt} {view.timeZone}
                </p>
              )}
              {!expired && (
                <p className="assistant-pending">
                  {locale === "es-MX"
                    ? "Propuesta sin confirmar"
                    : "Unconfirmed proposal"}
                </p>
              )}
              {expired ? (
                <p role="status">{t.expired}</p>
              ) : (
                <>
                  {voiceTurn &&
                    voiceTurn.transport.confirm &&
                    proposalSource.current === "voice" &&
                    views.length === 1 &&
                    !answers.length &&
                    view.action === "CREATE_EVENT" &&
                    view.scope === "OWN" &&
                    !overlap[view.proposalId] && (
                      <VisitVoiceTurn
                        confirmation={
                          call
                            ? clarifyVoice
                              ? notices.clarifyConfirm
                              : detail && "startsAt" in detail && privacy
                                ? confirmationText(
                                    detail.startsAt,
                                    detail.timeZone,
                                    privacy,
                                  )
                                : notices.confirmVisit
                            : undefined
                        }
                        voice={{
                          ...voiceTurn,
                          speak: (prompt, done) =>
                            call &&
                            prompt === "confirmVisit" &&
                            detail &&
                            "startsAt" in detail &&
                            privacy
                              ? speaker.confirmTime(
                                  detail.startsAt,
                                  detail.timeZone,
                                  privacy,
                                  done,
                                )
                              : announce(prompt, done),
                        }}
                        es={es}
                        key={clarifyVoice ? "clarification" : "confirmation"}
                        prompt={
                          clarifyVoice ? "clarifyConfirm" : "confirmVisit"
                        }
                        disabled={busy}
                        confirm={(audio) => click(view, "confirm", audio)}
                        liveConfirmation={{
                          proposalId: view.proposalId,
                          apply: (result) =>
                            click(view, "confirm", undefined, result),
                        }}
                      />
                    )}
                  <button
                    type="button"
                    className="assistant-confirm"
                    aria-label={
                      detail && es ? "Confirmar cita · " + t.confirm : t.confirm
                    }
                    disabled={busy || !!overlap[view.proposalId]}
                    onClick={() => void click(view, "confirm")}
                  >
                    {detail && es ? "Confirmar cita" : t.confirm}
                  </button>
                  {proposalSource.current === "text" && turns.length > 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        reset();
                        setText(turns[turns.length - 1].message);
                        instruction.current?.focus();
                      }}
                    >
                      {es ? "Editar mensaje" : "Edit message"}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void click(view, "discard")}
                  >
                    {t.discard}
                  </button>
                  {overlap[view.proposalId] && (
                    <div>
                      <p role="alert">{t.overlap}</p>
                      {detail &&
                        "startsAt" in detail &&
                        !!alternatives[view.proposalId]?.length && (
                          <div className="visit-choices">
                            <p>
                              {es
                                ? "Otros horarios disponibles"
                                : "Other available times"}
                            </p>
                            {alternatives[view.proposalId].map((time) => (
                              <button
                                type="button"
                                key={time}
                                disabled={
                                  busy || !reviseAriTime(detail, "", time)
                                }
                                onClick={() =>
                                  void chooseAlternative(view, time)
                                }
                              >
                                <ProposalTime
                                  value={time}
                                  zone={detail.timeZone}
                                  locale={locale}
                                />
                              </button>
                            ))}
                          </div>
                        )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void click(view, "confirm-overlap")}
                      >
                        {t.confirmOverlap}
                      </button>
                    </div>
                  )}
                </>
              )}
            </article>
          );
        })}
      <div ref={chatEnd} className="assistant-end" />
      {!call && !visit && (
        <form
          className="assistant-composer"
          onSubmit={(event) => {
            event.preventDefault();
            void prepare(text);
          }}
        >
          <label className="assistant-entry">
            <span
              className={
                transcriptRevision === undefined ? "assistant-sr" : undefined
              }
            >
              {transcriptRevision === undefined
                ? t.command
                : voiceText.transcript}
            </span>
            <textarea
              placeholder={
                locale === "es-MX"
                  ? "Escribe algo para tu agenda..."
                  : "Write something for your calendar..."
              }
              ref={instruction}
              rows={transcriptRevision === undefined ? 1 : 3}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing &&
                  transcriptRevision === undefined
                ) {
                  event.preventDefault();
                  if (text.trim() && !busy)
                    event.currentTarget.form?.requestSubmit();
                }
              }}
              value={text}
              maxLength={1024}
              readOnly={busy && views.length > 0}
              disabled={!!voicePhase || history.loading}
              onChange={(event) => {
                if (transcriptRevision === undefined) {
                  if (!chat) reset(!!event.target.value.trim());
                } else {
                  speaker.stop();
                  setClarify(false);
                  setQuestions([]);
                  setStepClarification(undefined);
                }
                setText(event.target.value);
              }}
            />
          </label>
          <button
            type="button"
            className="assistant-options"
            aria-expanded={options}
            aria-label={es ? "Opciones del mensaje" : "Message options"}
            onClick={() => {
              setMicPrompt(false);
              setOptions(!options);
            }}
          >
            {chat ? <Glyph name="settings" /> : "⚙"}
          </button>
          {chat && transport.voice && transcriptRevision === undefined && (
            <button
              type="button"
              className="assistant-mic"
              aria-label={
                voicePhase === "recording" ? voiceText.stop : voiceText.start
              }
              title={
                voicePhase === "recording" ? voiceText.stop : voiceText.start
              }
              aria-expanded={privacy ? undefined : micPrompt}
              data-recording={voicePhase === "recording"}
              disabled={
                history.loading ||
                (call && !voicePhase) ||
                !!text.trim() ||
                (busy && voicePhase !== "recording")
              }
              onClick={() => {
                if (voicePhase === "recording") stopCapture.current?.();
                else if (privacy) void record();
                else {
                  setOptions(false);
                  setMicPrompt(!micPrompt);
                }
              }}
            >
              <Glyph name={voicePhase === "recording" ? "stop" : "mic"} />
            </button>
          )}
          <div className="assistant-preferences" data-expanded={options}>
            {options && transport.voice && (
              <AriLearningControls locale={locale} />
            )}
            {!chat && (
              <p>
                {t.localized} {t.clear}
              </p>
            )}
            {!chat && (
              <label>
                {t.zone}
                <input
                  value={zone}
                  onChange={(event) => {
                    if (transcriptRevision === undefined && !voicePhase)
                      reset(true);
                    else {
                      setStepClarification(undefined);
                      setClarify(false);
                      setQuestions([]);
                    }
                    setZone(event.target.value);
                  }}
                  placeholder="America/Guatemala"
                />
              </label>
            )}
            <label>
              {t.visibility}
              <select
                value={visibility}
                onChange={(event) => {
                  if (transcriptRevision === undefined && !voicePhase)
                    reset(true);
                  else {
                    setStepClarification(undefined);
                    setClarify(false);
                    setQuestions([]);
                  }
                  setVisibility(event.target.value as typeof visibility);
                }}
              >
                <option value="">{t.select}</option>
                <option value="PRIVATE">{t.private}</option>
                <option value="SHARED">{t.shared}</option>
              </select>
            </label>
          </div>
          <button
            type="submit"
            className={
              transcriptRevision === undefined || chat
                ? "assistant-send"
                : undefined
            }
            aria-label={
              transcriptRevision !== undefined
                ? voiceText.send
                : !busy
                  ? (es ? "Enviar mensaje · " : "Send message · ") + t.prepare
                  : t.loading
            }
            disabled={busy || history.loading || (chat && !text.trim())}
          >
            {busy
              ? t.loading
              : transcriptRevision === undefined
                ? t.prepare
                : voiceText.send}
          </button>
        </form>
      )}
    </section>
  );
  return (
    <>
      {chat && (
        <ChatHistory
          locale={locale}
          history={history}
          busy={busy || call}
          clear={() => {
            reset();
            setTurns([]);
            setText("");
            setOptions(false);
            window.requestAnimationFrame(() => instruction.current?.focus());
          }}
        />
      )}
      {conversation}
    </>
  );
}
