import { publicReply } from "./ari-reply";
import type { VoicePreferences } from "./VoicePrivacyPanel";

/** Fixed public Spanish notices played only by an on-device browser voice. */
export type VoiceNotice =
  | "askTime"
  | "askPeriod"
  | "askAfternoon"
  | "confirmVisit"
  | "clarifyConfirm"
  | "askPlace"
  | "askPurpose"
  | "askMode"
  | "askAddress"
  | "reviewVisit"
  | "review"
  | "proposal"
  | "answer"
  | "clarify"
  | "unsupported"
  | "unavailable"
  | "applied"
  | "createdCall"
  | "discarded"
  | "overlap";
export type Playback = "idle" | "playing" | "paused" | "unavailable";

export const notices: Readonly<Record<VoiceNotice, string>> = {
  askAfternoon:
    "¿Por la mañana o por la tarde? También puedes decir la hora completa.",
  clarifyConfirm:
    "No me quedó claro. Revisa la frase en pantalla o usa el botón.",
  confirmVisit: "La propuesta está en pantalla. ¿Confirmas la cita?",
  askTime: "Me falta la hora. ¿A qué hora quieres ir?",
  askPeriod:
    "¿Por la mañana o por la noche? También puedes decir la hora completa.",
  askPlace: "Me falta el lugar. ¿Dónde será la cita?",
  askPurpose: "¿Me puedes decir para qué es la cita?",
  askMode: "¿La cita es presencial, virtual o telefónica?",
  askAddress: "Me falta la dirección. ¿Me la puedes decir?",
  reviewVisit: "Ya tengo los datos. Revisa el resumen en la aplicación.",
  review: "Revisa la transcripción antes de continuar.",
  proposal: "Hay una propuesta para revisar.",
  answer: "La respuesta está disponible para revisar.",
  clarify: "Se necesita una aclaración.",
  unsupported:
    "No tengo autorización para realizar esa acción y no fui desarrollado para esa función",
  unavailable: "El servicio no está disponible.",
  applied: "La operación se aplicó.",
  createdCall: "Listo, tu cita quedó agendada.",
  discarded: "La propuesta se descartó.",
  overlap: "Hay un cruce de horario para revisar.",
};

const sensitiveFields = ["name", "case", "address", "time", "reason"] as const;
type SensitiveField = (typeof sensitiveFields)[number];

// Only explicit data properties of this snapshot count as consent.
function ownValue(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  return Object.getOwnPropertyDescriptor(value, key)?.value;
}

export function selectLocalSpeech(
  fragments: readonly { field: string; text: string }[],
  context: {
    source: "voice" | "text";
    authorizationVerified: boolean;
    visible: boolean;
    preferences?: Pick<VoicePreferences, SensitiveField | "notices">;
  },
): string | null {
  const preferences = ownValue(context, "preferences");
  if (
    ownValue(context, "source") !== "voice" ||
    ownValue(context, "authorizationVerified") !== true ||
    ownValue(context, "visible") !== true ||
    ownValue(preferences, "notices") !== true
  )
    return null;

  const parts: string[] = [];
  for (const fragment of fragments) {
    const field = ownValue(fragment, "field");
    const knownField = sensitiveFields.find((allowed) => allowed === field);
    if (!knownField || ownValue(preferences, knownField) !== true) continue;
    const text = ownValue(fragment, "text");
    if (typeof text === "string" && text.trim()) parts.push(text.trim());
  }
  return parts.length ? parts.join(" ") : null;
}

export function createLocalVoiceFeedback(onState: (state: Playback) => void) {
  type NoticePlayback = {
    utterance: SpeechSynthesisUtterance;
    submitted: boolean;
    started: boolean;
  };
  let current: NoticePlayback | undefined;
  let state: Playback = "idle";
  const emit = (next: Playback) => {
    state = next;
    onState(next);
  };
  const engine = () =>
    typeof window !== "undefined" &&
    typeof window.speechSynthesis !== "undefined" &&
    typeof window.SpeechSynthesisUtterance === "function"
      ? window.speechSynthesis
      : undefined;
  const detach = (utterance: SpeechSynthesisUtterance) => {
    utterance.onstart = null;
    utterance.onend = null;
    utterance.onerror = null;
    utterance.onpause = null;
    utterance.onresume = null;
  };
  function playText(text: string, rate: number, onSpoken?: () => void) {
    if (
      typeof rate !== "number" ||
      !Number.isFinite(rate) ||
      rate < 0.5 ||
      rate > 2 ||
      !Number.isInteger(rate * 4)
    )
      return;
    const synth = engine();
    if (!synth) {
      emit("unavailable");
      return;
    }
    if (current || synth.speaking || synth.pending || synth.paused) return;
    let playback: NoticePlayback | undefined;
    try {
      const voices = synth
        .getVoices()
        .filter(
          (voice) =>
            voice.localService === true && /^es(?:-|$)/iu.test(voice.lang),
        );
      const voice =
        voices.find((item) => /^es-mx$/iu.test(item.lang)) ?? voices[0];
      if (!voice) {
        emit("unavailable");
        return;
      }
      const utterance = new window.SpeechSynthesisUtterance(text);
      utterance.lang = voice.lang;
      utterance.voice = voice;
      utterance.rate = rate;
      const noticePlayback = { utterance, submitted: false, started: false };
      current = playback = noticePlayback;
      utterance.onstart = () => {
        if (current === noticePlayback) {
          noticePlayback.started = true;
          emit("playing");
        }
      };
      utterance.onend = () => {
        if (current === noticePlayback) {
          detach(utterance);
          current = undefined;
          emit("idle");
          if (noticePlayback.started) onSpoken?.();
        }
      };
      utterance.onerror = () => {
        if (current === noticePlayback) {
          detach(utterance);
          current = undefined;
          emit("unavailable");
        }
      };
      utterance.onpause = () => {
        if (current === noticePlayback) emit("paused");
      };
      utterance.onresume = () => {
        if (current === noticePlayback) emit("playing");
      };
      emit("playing");
      // The state callback can revoke the notice before the browser sees it.
      if (current !== noticePlayback) return;
      noticePlayback.submitted = true;
      synth.speak(utterance);
    } catch {
      if (current !== playback) return;
      if (
        playback?.submitted &&
        (playback.started || synth.pending || synth.speaking)
      ) {
        finish("unavailable");
        return;
      }
      if (playback) detach(playback.utterance);
      current = undefined;
      emit("unavailable");
    }
  }
  function pause() {
    const synth = engine();
    const playback = current;
    if (!playback?.started || state !== "playing" || !synth || synth.pending)
      return;
    try {
      synth.pause();
      if (current === playback) emit("paused");
    } catch {
      if (current === playback) finish("unavailable");
    }
  }
  function resume() {
    const synth = engine();
    const playback = current;
    if (!playback?.started || state !== "paused" || !synth || synth.pending)
      return;
    try {
      synth.resume();
      if (current === playback) emit("playing");
    } catch {
      if (current === playback) finish("unavailable");
    }
  }
  function finish(next: "idle" | "unavailable") {
    if (!current) return;
    const { utterance, submitted, started } = current;
    detach(utterance);
    current = undefined;
    if (!submitted) {
      emit(next);
      return;
    }
    const synth = engine();
    // Browser cancellation is global: never cancel a queue containing other speech.
    if (synth && (!synth.pending || (!started && !synth.speaking))) {
      try {
        synth.cancel();
        if (synth.paused && !synth.pending && !synth.speaking) synth.resume();
      } catch {
        if (!current) emit("unavailable");
        return;
      }
    } else {
      emit("unavailable");
      return;
    }
    if (!current) emit(next);
  }
  function play(notice: VoiceNotice, rate: number, onSpoken?: () => void) {
    if (Object.hasOwn(notices, notice))
      playText(notices[notice], rate, onSpoken);
  }
  function confirmTime(
    startsAt: string,
    timeZone: string,
    preferences: VoicePreferences,
    onSpoken?: () => void,
  ) {
    if (
      ownValue(preferences, "notices") !== true ||
      typeof document === "undefined" ||
      document.visibilityState !== "visible"
    )
      return;
    playText(
      confirmationText(startsAt, timeZone, preferences),
      preferences.rate,
      onSpoken,
    );
  }
  function respond(text: string, preferences: VoicePreferences) {
    if (
      ownValue(preferences, "notices") !== true ||
      typeof document === "undefined" ||
      document.visibilityState !== "visible" ||
      !publicReply(text)
    )
      return;
    finish("idle");
    playText(text, preferences.rate);
  }
  return {
    play,
    respond,
    confirmTime,
    pause,
    resume,
    stop: () => finish("idle"),
  };
}

export function confirmationText(
  startsAt: string,
  timeZone: string,
  preferences: VoicePreferences,
) {
  if (
    ownValue(preferences, "time") !== true ||
    ownValue(preferences, "notices") !== true
  )
    return notices.confirmVisit;
  try {
    const time = new Intl.DateTimeFormat("es-MX", {
      timeZone,
      dateStyle: "long",
      timeStyle: "short",
    }).format(new Date(startsAt));
    return "La cita sería el " + time + ". ¿Confirmas la cita?";
  } catch {
    return notices.confirmVisit;
  }
}
