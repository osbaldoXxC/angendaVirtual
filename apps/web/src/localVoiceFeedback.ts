import type { VoicePreferences } from "./VoicePrivacyPanel";

/** Fixed public Spanish notices played only by an on-device browser voice. */
export type VoiceNotice =
  | "review"
  | "proposal"
  | "answer"
  | "clarify"
  | "unsupported"
  | "unavailable"
  | "applied"
  | "discarded"
  | "overlap";
export type Playback = "idle" | "playing" | "paused" | "unavailable";

const notices: Record<VoiceNotice, string> = {
  review: "Revisa la transcripción antes de continuar.",
  proposal: "Hay una propuesta para revisar.",
  answer: "La respuesta está disponible para revisar.",
  clarify: "Se necesita una aclaración.",
  unsupported:
    "No tengo autorización para realizar esa acción y no fui desarrollado para esa función",
  unavailable: "El servicio no está disponible.",
  applied: "La operación se aplicó.",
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
  let current: SpeechSynthesisUtterance | undefined;
  let state: Playback = "idle";
  let started = false;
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
  function play(notice: VoiceNotice, rate: number) {
    if (
      !Object.prototype.hasOwnProperty.call(notices, notice) ||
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
      const utterance = new window.SpeechSynthesisUtterance(notices[notice]);
      utterance.lang = voice.lang;
      utterance.voice = voice;
      utterance.rate = rate;
      current = utterance;
      started = false;
      utterance.onstart = () => {
        if (current === utterance) {
          started = true;
          emit("playing");
        }
      };
      utterance.onend = () => {
        if (current === utterance) {
          detach(utterance);
          current = undefined;
          started = false;
          emit("idle");
        }
      };
      utterance.onerror = () => {
        if (current === utterance) {
          detach(utterance);
          current = undefined;
          started = false;
          emit("unavailable");
        }
      };
      utterance.onpause = () => {
        if (current === utterance) emit("paused");
      };
      utterance.onresume = () => {
        if (current === utterance) emit("playing");
      };
      emit("playing");
      synth.speak(utterance);
    } catch {
      if (current) detach(current);
      current = undefined;
      started = false;
      emit("unavailable");
    }
  }
  function pause() {
    const synth = engine();
    if (!current || !started || state !== "playing" || !synth || synth.pending)
      return;
    try {
      synth.pause();
      emit("paused");
    } catch {
      emit("unavailable");
    }
  }
  function resume() {
    const synth = engine();
    if (!current || !started || state !== "paused" || !synth || synth.pending)
      return;
    try {
      synth.resume();
      emit("playing");
    } catch {
      emit("unavailable");
    }
  }
  function stop() {
    if (!current) return;
    const utterance = current;
    const synth = engine();
    detach(utterance);
    current = undefined;
    // Browser cancellation is global: never cancel a queue containing other speech.
    if (synth && (!synth.pending || (!started && !synth.speaking))) {
      try {
        synth.cancel();
        if (synth.paused && !synth.pending && !synth.speaking) synth.resume();
      } catch {
        started = false;
        emit("unavailable");
        return;
      }
    } else {
      started = false;
      emit("unavailable");
      return;
    }
    started = false;
    emit("idle");
  }
  return { play, pause, resume, stop };
}
