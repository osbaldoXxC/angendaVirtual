import { ChatHistory, ChatTranscript, useChatHistory } from "./ChatHistory";
import { useEffect, useRef, useState, type FormEvent } from "react";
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
import { startWavCapture } from "./wavMicrophone";
import { VoicePrivacyPanel, type VoicePreferences } from "./VoicePrivacyPanel";
import {
  createLocalVoiceFeedback,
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
export type NluClickResult = { status: string; confirmationToken?: string };
type Controls = readonly {
  timeZone?: string;
  visibility?: "PRIVATE" | "SHARED";
}[];
export interface VoiceTransport {
  configure(
    preferences: VoicePreferences,
    signal: AbortSignal,
  ): Promise<
    { status: "configured"; revision: number } | { status: "unavailable" }
  >;
  transcribe(
    audio: Blob,
    signal: AbortSignal,
    privacyRevision: number,
  ): Promise<
    | { status: "review_required"; text: string; revision: number }
    | { status: "invalid" | "stale" | "unavailable" }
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

  function cancel(id: string) {
    void post(`${nluRoot}${id}/cancel`, {}).catch(() => {});
  }

  const revokeVoice = (id: string) => {
    void post(`${nluRoot}voice/${id}/revoke`, {}).catch(() => {});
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

  const voice: VoiceTransport | undefined = voiceEnabled
    ? {
        async configure(settings, signal) {
          const expected = generation;
          if (signal.aborted) return nluUnavailable;
          try {
            const response = await post(`${nluRoot}voice/configure`, settings);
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
            if (voiceId) revokeVoice(voiceId);
            voiceId = value.id;
            return { status: "configured", revision: value.revision };
          } catch {
            return nluUnavailable;
          }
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
            };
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
              }
            : nluUnavailable;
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
  detail,
  locale,
}: {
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
          <dt>{t.zone}</dt>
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
      <dt>{t.visibility}</dt>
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
  locale,
  onClose,
  onApplied,
  onUnauthorized,
}: {
  transport: NluTransport;
  sessionKey: string;
  defaultZone?: string;
  interaction?: "chat" | "guided";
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
    { message: string; reply: string; clarification?: boolean }[]
  >([]);
  const [options, setOptions] = useState(false);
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
  const [zone, setZone] = useState(defaultZone);
  const [visibility, setVisibility] = useState<"" | "PRIVATE" | "SHARED">("");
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
  const stopCapture = useRef<(() => void) | undefined>(undefined);
  const proposalSource = useRef<"text" | "voice">("text");
  const textContinuation = useRef<string | undefined>(undefined);
  const [privacy, setPrivacy] = useState<VoicePreferences>();
  const [privacyKey, setPrivacyKey] = useState(0);
  const [playback, setPlayback] = useState<Playback>("idle");
  const [speaker] = useState(() => createLocalVoiceFeedback(setPlayback));
  function announce(notice: VoiceNotice) {
    if (privacy?.notices && document.visibilityState === "visible")
      speaker.play(notice, privacy.rate);
  }

  const reset = (preserveTextContinuation = false) => {
    if (!preserveTextContinuation) textContinuation.current = undefined;
    feedbackScope.current++;
    generation.current++;
    speaker.stop();
    setPlayback("idle");
    controller.current?.abort();
    controller.current = null;
    stopCapture.current = undefined;
    transport.close();
    setTranscriptRevision(undefined);
    setVoicePhase(undefined);
    setClarify(false);
    setStepClarification(undefined);
    setViews([]);
    setAnswers([]);
    setQuestions([]);
    setOverlap({});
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
      setVisibility("");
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
      generation.current++;
      speaker.stop();
      controller.current?.abort();
      transport.close();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [transport, sessionKey, defaultZone]);
  async function record() {
    const voice = transport.voice;
    if (!voice || busy || !privacy || document.visibilityState !== "visible")
      return;
    reset();
    setText("");
    const token = ++generation.current;
    const abort = new AbortController();
    controller.current = abort;
    const isCurrent = () =>
      token === generation.current && !abort.signal.aborted;
    setBusy(true);
    setVoicePhase("permission");
    try {
      const access = await voice.configure({ ...privacy }, abort.signal);
      if (!isCurrent()) return;
      if (
        access.status !== "configured" ||
        !Number.isSafeInteger(access.revision) ||
        access.revision <= 0 ||
        document.visibilityState !== "visible"
      ) {
        setNotice(voiceText.error);
        return;
      }
      const capture = await startWavCapture(abort.signal);
      // Await result even after disposal so the recorder's abort is observed.
      if (isCurrent()) {
        stopCapture.current = capture.stop;
        setVoicePhase("recording");
      }
      const audio = await capture.result;
      if (!isCurrent()) return;
      stopCapture.current = undefined;
      setVoicePhase("transcribing");
      const result = await voice.transcribe(
        audio,
        abort.signal,
        access.revision,
      );
      if (!isCurrent()) return;
      if (result.status === "review_required") {
        setText(result.text);
        setTranscriptRevision(result.revision);
        announce("review");
      } else setNotice(voiceText.error);
    } catch {
      if (isCurrent()) setNotice(voiceText.error);
    } finally {
      if (isCurrent()) {
        setVoicePhase(undefined);
        setBusy(false);
        stopCapture.current = undefined;
      }
    }
  }

  async function prepare(event: FormEvent) {
    event.preventDefault();
    if (busy || history.loading) return;
    if (!text.trim()) {
      if (chat) return;
      setNotice(t.unavailable);
      return;
    }
    const revision = transcriptRevision;
    setOptions(false);
    if (revision === undefined) {
      setTurns((previous) => [
        ...previous,
        { message: text.trim(), reply: "" },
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
        zone.trim() || visibility
          ? Array.from({ length: 5 }, () => ({
              ...(zone.trim() ? { timeZone: zone.trim() } : {}),
              ...(visibility ? { visibility } : {}),
            }))
          : [];
      const result =
        revision !== undefined && voice
          ? await voice.prepare(
              { revision, text: text.trim(), controls },
              abort.signal,
            )
          : await transport.prepare(
              {
                text,
                controls,
                ...(chat ? { conversationId: history.active } : {}),
                ...(continuationId ? { continuationId } : {}),
              },
              abort.signal,
            );
      if (token !== generation.current || abort.signal.aborted) return;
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
      if (revision !== undefined) {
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
      if (result.status === "review") {
        proposalSource.current = revision === undefined ? "text" : "voice";
        if (revision === undefined)
          reply(
            result.views.length
              ? es
                ? "Preparé una propuesta. Revisa los datos antes de confirmarla."
                : "Review the proposal before confirming."
              : es
                ? "Consulté tu agenda."
                : "I checked your calendar.",
          );
        setAnswers(result.answers ?? []);
        setViews(result.views);
        setNow(Date.now());
      } else if (result.status === "unavailable") {
        setNotice(t.unavailable);
        if (revision === undefined) {
          if (chat) reply(t.unavailable);
          else setText(text);
        }
      } else {
        if (revision === undefined) {
          reply(result.questions.join("\n"), true);
          if (!chat) setText(text);
        }
        setQuestions(result.questions);
        const next =
          "transcriptRevision" in result
            ? result.transcriptRevision
            : undefined;
        const sentText = revision !== undefined ? text.trim() : text;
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
        setNotice(t.unavailable);
        if (revision === undefined) {
          if (chat) reply(t.unavailable);
          else setText(text);
        }
      }
    } finally {
      if (token === generation.current) setBusy(false);
    }
  }
  async function click(
    view: NluView,
    action: "confirm" | "discard" | "confirm-overlap",
  ) {
    if (busy || !supportedView(view) || view.expiresAt <= Date.now()) return;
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
      const result = await source.click(event, abort.signal);
      if (token !== generation.current || abort.signal.aborted) return;
      if (
        result.status === "overlap" &&
        typeof result.confirmationToken === "string" &&
        /^[0-9a-f]{64}$/.test(result.confirmationToken)
      ) {
        if (proposalSource.current === "voice") announce("overlap");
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
        if (proposalSource.current === "text" && views.length === 1)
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
        if (proposalSource.current === "voice")
          announce(result.status === "discarded" ? "discarded" : "applied");
      } else setNotice(t.unavailable);
    } catch {
      if (token === generation.current && !abort.signal.aborted)
        setNotice(t.unavailable);
    } finally {
      if (token === generation.current) setBusy(false);
    }
  }
  const conversation = (
    <section
      className="auth-panel assistant-conversation"
      aria-labelledby="nlu-title"
    >
      <div className="row assistant-heading">
        <div>
          <h2 id="nlu-title">{t.title}</h2>
          <p>
            {locale === "es-MX"
              ? "Organiza citas mediante lenguaje natural"
              : "Organize appointments using natural language"}
          </p>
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

      {chat && <ChatTranscript history={history} locale={locale} />}
      {transport.voice && (
        <VoicePrivacyPanel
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
          }}
        />
      )}
      {transport.voice && privacy && (
        <div className="row">
          <button type="button" disabled={busy} onClick={() => void record()}>
            {voiceText.start}
          </button>
          {voicePhase === "recording" && (
            <button type="button" onClick={() => stopCapture.current?.()}>
              {voiceText.stop}
            </button>
          )}
          {(voicePhase || transcriptRevision !== undefined) && (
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
      {transcriptRevision !== undefined && (
        <p role="status">{voiceText.review}</p>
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
              ? "¿Qué quieres organizar hoy? Puedes consultar tu agenda o pedirme una cita. Revisarás cada cambio antes de confirmarlo."
              : "What would you like to organize today? Ask in Spanish about your calendar or request an appointment. You review each change before confirming."}
          </p>
        )}
      {turns.map((turn, index) => (
        <div className="assistant-turn" key={index}>
          <p className="assistant-user-message">{turn.message}</p>
          {turn.reply &&
            ((chat &&
              (index < turns.length - 1 ||
                (turn.clarification && !questions.length))) ||
              (views.length > 0 && !questions.length)) && (
              <p className="assistant-reply" role="status">
                {turn.reply}
              </p>
            )}
        </div>
      ))}
      {busy && !voicePhase && <p role="status">{t.loading}</p>}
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
      {!stepClarification &&
        questions.map((question, index) => (
          <p role="status" key={index}>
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
      {clarify && !busy && (text || turns.length > 0) && (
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
                <CreationDetails detail={detail} locale={locale} />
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
                      {es ? "Editar" : "Edit"}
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
      <form
        className="assistant-composer"
        onSubmit={(event) => void prepare(event)}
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
            rows={1}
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
          onClick={() => setOptions(!options)}
        >
          ⚙
        </button>
        <div className="assistant-preferences" data-expanded={options}>
          <p>
            {t.localized}{" "}
            {chat
              ? es
                ? "Enviar otro mensaje sustituye las propuestas pendientes."
                : "Sending another message replaces pending proposals."
              : t.clear}
          </p>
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
            transcriptRevision === undefined ? "assistant-send" : undefined
          }
          aria-label={
            transcriptRevision === undefined && !busy
              ? (es ? "Enviar mensaje · " : "Send message · ") + t.prepare
              : undefined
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
    </section>
  );
  return (
    <>
      {chat && (
        <ChatHistory
          locale={locale}
          history={history}
          busy={busy}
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
