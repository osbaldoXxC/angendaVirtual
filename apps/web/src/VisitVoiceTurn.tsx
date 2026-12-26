import { useEffect, useRef, useState } from "react";
import type { NluClickResult, VoiceTransport } from "./NluConversation";
import type { VoiceNotice } from "./localVoiceFeedback";
import { startWavCapture } from "./wavMicrophone";
import { Glyph } from "./WorkspaceNavigation";

export type VisitVoice = {
  transport: VoiceTransport;
  privacyRevision: number;
  onRevision: (revision: number) => void;
  call: boolean;
  muted?: boolean;
  speak: (prompt: VoiceNotice, onSpoken?: () => void) => void;
  stop: () => void;
};

export function VisitVoiceTurn({
  voice,
  prompt,
  es,
  answer,
  confirm,
  liveConfirmation,
  disabled,
}: {
  voice: VisitVoice;
  prompt: VoiceNotice;
  es: boolean;
  answer?: (text: string, revision: number) => boolean;
  confirm?: (audio: Blob) => Promise<void>;
  liveConfirmation?: {
    proposalId: string;
    apply: (result: NluClickResult) => Promise<void>;
  };
  disabled?: boolean;
}) {
  const [phase, setPhase] = useState<
    "idle" | "opening" | "recording" | "processing" | "retry"
  >("idle");
  const [partial, setPartial] = useState("");
  const current = useRef<AbortController | undefined>(undefined);
  const finish = useRef<(() => void) | undefined>(undefined);
  const latest = useRef({ voice, answer, confirm, liveConfirmation, disabled });
  latest.current = { voice, answer, confirm, liveConfirmation, disabled };
  const autoStart = useRef<number | undefined>(undefined);
  useEffect(() => {
    const session = latest.current.voice;
    session.stop();
    setPhase("idle");
    if (session.muted) return;
    let disposed = false;
    session.speak(prompt, () => {
      if (!disposed && session.call && prompt !== "reviewVisit")
        autoStart.current = window.setTimeout(() => {
          if (!disposed) void listen();
        }, 420);
    });
    return () => {
      disposed = true;
      window.clearTimeout(autoStart.current);
      session.stop();
      current.current?.abort();
      current.current = undefined;
    };
  }, [prompt, voice.muted]);
  async function listen() {
    window.clearTimeout(autoStart.current);
    if (
      current.current ||
      latest.current.disabled ||
      latest.current.voice.muted ||
      document.visibilityState !== "visible"
    )
      return;
    voice.stop();
    const abort = new AbortController();
    current.current = abort;
    const live = () =>
      !abort.signal.aborted && document.visibilityState === "visible";
    setPhase("opening");
    try {
      const intended = latest.current.liveConfirmation;
      const stream = voice.transport.beginLive?.(
        voice.privacyRevision,
        abort.signal,
        (text) => {
          if (live()) setPartial(text);
        },
        intended?.proposalId,
      );
      const capture = await startWavCapture(abort.signal, true, stream?.frame);
      if (live()) {
        finish.current = capture.stop;
        setPhase("recording");
      }
      const audio = await capture.result;
      if (!live()) return;
      setPhase("processing");
      if (latest.current.confirm) {
        if (stream && intended) {
          const result = await stream.finish();
          if (live() && result) await intended.apply(result);
        } else await latest.current.confirm(audio);
        if (live()) setPhase("retry");
        return;
      }
      const result = stream
        ? await stream.finish()
        : await voice.transport.transcribe(
            audio,
            abort.signal,
            voice.privacyRevision,
          );
      if (!live()) return;
      if (
        result?.status !== "review_required" ||
        typeof result.revision !== "number" ||
        typeof result.text !== "string"
      )
        throw Error();
      voice.onRevision(result.revision);
      if (
        latest.current.voice.call &&
        (result.confidence === undefined || result.confidence < 0.85)
      ) {
        setPhase("retry");
        return;
      }
      const accepted = latest.current.answer?.(result.text, result.revision);
      setPhase(accepted ? "idle" : "retry");
    } catch (error) {
      if (live()) {
        setPhase("retry");
        if (
          latest.current.voice.call &&
          error instanceof Error &&
          error.name === "NoSpeechError"
        ) {
          autoStart.current = window.setTimeout(() => void listen(), 420);
        }
      }
    } finally {
      if (current.current === abort) {
        abort.abort();
        setPartial("");
        current.current = undefined;
        finish.current = undefined;
      }
    }
  }
  if (prompt === "reviewVisit") return null;
  return (
    <div className="visit-voice">
      {partial && (
        <p aria-live="off">
          <strong>{es ? "Transcripción en vivo" : "Live transcript"}</strong>{" "}
          {partial}
        </p>
      )}
      {voice.call &&
        (phase === "opening" ||
          phase === "recording" ||
          phase === "processing") && (
          <p role="status">
            {phase === "processing"
              ? es
                ? "Procesando…"
                : "Processing…"
              : es
                ? "Escuchando…"
                : "Listening…"}
          </p>
        )}
      {confirm && (
        <p>
          {es
            ? prompt === "clarifyConfirm"
              ? voice.call
                ? "Repite «confirmo» o usa el botón."
                : "Di «guarda esta cita» o usa el botón."
              : "Di «confirmo» o usa el botón para guardar."
            : prompt === "clarifyConfirm"
              ? voice.call
                ? "Repeat “confirmo” or use the button."
                : "Say “guarda esta cita” or use the button."
              : "Say “confirmo” or use the button to save."}
        </p>
      )}
      {phase === "retry" && (
        <p role="status">
          {es
            ? "No lo entendí. Inténtalo otra vez o responde en pantalla."
            : "Try again or answer on screen."}
        </p>
      )}
      <button
        type="button"
        disabled={
          disabled ||
          voice.muted ||
          phase === "opening" ||
          phase === "processing"
        }
        onClick={() =>
          phase === "recording" ? finish.current?.() : void listen()
        }
      >
        <Glyph name={phase === "recording" ? "stop" : "mic"} />
        {phase === "recording"
          ? es
            ? "Terminar respuesta"
            : "Finish reply"
          : phase === "opening" || phase === "processing"
            ? es
              ? "Un momento…"
              : "One moment…"
            : es
              ? confirm
                ? "Confirmar con voz"
                : "Responder con voz"
              : confirm
                ? "Confirm by voice"
                : "Reply by voice"}
      </button>
      {(phase === "recording" || phase === "opening") && (
        <button
          type="button"
          onClick={() => {
            current.current?.abort();
            current.current = undefined;
            setPhase("idle");
          }}
        >
          {es ? "Cancelar" : "Cancel"}
        </button>
      )}
    </div>
  );
}
