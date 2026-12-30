import { useState } from "react";
import type { Locale } from "./messages";
import type { Playback } from "./localVoiceFeedback";

export type VoicePreferences = Readonly<{
  microphone: true;
  notices: boolean;
  rate: number;
  name: boolean;
  case: boolean;
  address: boolean;
  time: boolean;
  reason: boolean;
}>;

const fields = ["name", "case", "address", "time", "reason"] as const;
const copy = {
  "es-MX": {
    heading: "Privacidad de voz",
    enable: "Habilitar micrófono para esta sesión",
    change: "Desactivar voz y revisar privacidad",
    help: "El micrófono se abre al grabar. Ari lee preguntas y avisos en español. Los datos de las citas se mantienen en pantalla.",
    notices: "Escuchar avisos generales en este dispositivo",
    rate: "Velocidad de lectura",
    privacy: "Preferencias de lectura de datos privados",
    name: "Nombres",
    case: "Expedientes",
    address: "Direcciones",
    time: "Horarios",
    reason: "Motivos",
    pause: "Pausar aviso",
    resume: "Reanudar aviso",
    stop: "Detener aviso",
    unavailable:
      "La lectura local no está disponible. Consulta la respuesta en pantalla.",
  },
  "en-US": {
    heading: "Voice privacy",
    enable: "Enable microphone for this session",
    change: "Disable voice and review privacy",
    help: "The microphone opens when you record. Local speech only announces general updates in Spanish. Appointment details stay on screen.",
    notices: "Play general announcements on this device",
    rate: "Speech rate",
    privacy: "Private information speech preferences",
    name: "Names",
    case: "Case files",
    address: "Addresses",
    time: "Times",
    reason: "Reasons",
    pause: "Pause announcement",
    resume: "Resume announcement",
    stop: "Stop announcement",
    unavailable: "Local speech is unavailable. Read the response on screen.",
  },
} as const;

export function VoicePrivacyPanel({
  locale,
  enabled,
  compact = false,
  inCall = false,
  startOnEnable = false,
  busy,
  onChange,
  onCall,
  state,
  control,
}: {
  locale: Locale;
  enabled: boolean;
  compact?: boolean;
  inCall?: boolean;
  startOnEnable?: boolean;
  busy: boolean;
  onChange: (choice?: VoicePreferences) => void;
  onCall?: (choice: VoicePreferences) => void;
  state: Playback;
  control: (action: "pause" | "resume" | "stop") => void;
}) {
  const t = copy[locale];
  const [choice, setChoice] = useState<VoicePreferences>({
    microphone: true,
    notices: false,
    rate: 1,
    name: false,
    case: false,
    address: false,
    time: false,
    reason: false,
  });
  if (!enabled)
    return (
      <fieldset className="assistant-voice" disabled={busy}>
        <legend>{t.heading}</legend>
        <p>
          {compact
            ? locale === "es-MX"
              ? "Graba hasta 60 segundos. Revisa el texto antes de enviarlo."
              : "Record up to 60 seconds. Review the text before sending."
            : t.help}
        </p>
        <button
          type="button"
          className="primary"
          onClick={() => onChange(choice)}
        >
          {startOnEnable
            ? locale === "es-MX"
              ? "Habilitar y grabar"
              : "Enable and record"
            : t.enable}
        </button>
        {onCall && (
          <div className="ari-call-option">
            <button
              type="button"
              onClick={() => onCall({ ...choice, notices: true })}
            >
              {locale === "es-MX"
                ? "Iniciar llamada con Ari"
                : "Start a call with Ari"}
            </button>
            <p>
              {locale === "es-MX"
                ? "Ari escucha durante la llamada, incluso mientras habla. Puedes interrumpirla, silenciar el micrófono o colgar."
                : "Ari keeps listening while speaking. You can interrupt, mute the microphone or hang up."}
            </p>
          </div>
        )}
        <details open={!compact}>
          <summary>
            {locale === "es-MX" ? "Lectura en voz alta" : "Read aloud"}
          </summary>
          {compact && <p>{t.help}</p>}
          <label>
            <input
              type="checkbox"
              checked={choice.notices}
              onChange={(e) =>
                setChoice({ ...choice, notices: e.target.checked })
              }
            />
            {compact && locale === "es-MX"
              ? "Escuchar preguntas y avisos de Ari en este dispositivo"
              : t.notices}
          </label>
          <label>
            {t.rate}
            <select
              disabled={!choice.notices}
              value={choice.rate}
              onChange={(e) =>
                setChoice({ ...choice, rate: Number(e.target.value) })
              }
            >
              {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((rate) => (
                <option key={rate} value={rate}>
                  {rate}×
                </option>
              ))}
            </select>
          </label>
          <details>
            <summary>{t.privacy}</summary>
            {fields.map((key) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={choice[key]}
                  onChange={(e) =>
                    setChoice({ ...choice, [key]: e.target.checked })
                  }
                />
                {t[key]}
              </label>
            ))}
          </details>
        </details>
      </fieldset>
    );
  return (
    <div className="assistant-voice-active">
      {onCall && (
        <button
          type="button"
          disabled={busy}
          onClick={() => onCall({ ...choice, notices: true })}
        >
          {locale === "es-MX"
            ? "Iniciar llamada con Ari"
            : "Start a call with Ari"}
        </button>
      )}
      {!inCall && (
        <button type="button" onClick={() => onChange()}>
          {t.change}
        </button>
      )}
      {state === "playing" && (
        <button type="button" onClick={() => control("pause")}>
          {t.pause}
        </button>
      )}
      {state === "paused" && (
        <button type="button" onClick={() => control("resume")}>
          {t.resume}
        </button>
      )}
      {(state === "paused" || state === "playing") && (
        <button type="button" onClick={() => control("stop")}>
          {t.stop}
        </button>
      )}
      {state === "unavailable" && <p role="status">{t.unavailable}</p>}
    </div>
  );
}
