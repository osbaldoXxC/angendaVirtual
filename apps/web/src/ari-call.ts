import { encodeWav, startWavCapture, type WavCapture } from "./wavMicrophone";

export const callDefaults = {
  frameSize: 1024,
  disabledMs: 10_000,
  minRms: 0.012,
  noiseRatio: 2.6,
  noiseAdaptation: 0.08,
  echoRms: 0.038,
  echoTailMs: 220,
  preRollMs: 300,
  onsetMs: 200,
  interruptMs: 200,
  completeMs: 900,
  pauseMs: 900,
  unfinishedMs: 2500,
  partialStableMs: 450,
  maxTurnMs: 60_000,
  processingMs: 45_000,
  playbackMs: 60_000,
  retryMs: 1800,
  confidence: 0.85,
};
type Settings = typeof callDefaults;
export type CallSession =
  "IDLE" | "CONNECTING" | "ACTIVE" | "RECONNECTING" | "ENDING" | "ENDED";
export type CallState =
  | "LISTENING"
  | "USER_SPEAKING"
  | "WAITING_END"
  | "TRANSCRIBING"
  | "PROCESSING"
  | "ASSISTANT_SPEAKING"
  | "INTERRUPTED"
  | "RECOVERING";
export const callLabels: Record<CallState, [string, string]> = {
  LISTENING: ["Escuchando…", "Listening…"],
  USER_SPEAKING: ["Te escucho…", "Listening to you…"],
  WAITING_END: ["Te escucho…", "Listening to you…"],
  TRANSCRIBING: ["Transcribiendo…", "Transcribing…"],
  PROCESSING: ["Procesando…", "Processing…"],
  ASSISTANT_SPEAKING: ["Ari está hablando…", "Ari is speaking…"],
  INTERRUPTED: ["Te escucho…", "Listening to you…"],
  RECOVERING: ["Recuperando audio…", "Recovering audio…"],
};
// Vosk reports the weakest word. A mi/mis variation should not discard a
// complete personal lookup corroborated by the same turn's partial result.
// Only the original final transcript may go to NLU, never the partial.
export function canInterpretSpeech(
  message: string,
  partial: string,
  confidence?: number,
  threshold = callDefaults.confidence,
) {
  if (!message || message.length > 1024) return false;
  if (confidence === undefined) return true;
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1)
    return false;
  if (confidence >= threshold || /^¡?hola(?: ari)?[!.]?$/iu.test(message))
    return true;
  const normalize = (value: string) =>
    value.trim().toLowerCase().replace(/[.?]$/u, "").replace(/\s+/gu, " ");
  const final = normalize(message);
  return (
    confidence > 0 &&
    /^(?:consulta|muestra|muéstrame|dime) (?:mis citas|mi agenda)(?: (?:de |para )?(?:hoy|mañana|pasado mañana|esta semana))?$/u.test(
      final,
    ) &&
    normalize(partial).replace(/\bmi citas\b/u, "mis citas") === final
  );
}

// Partial hypotheses are hints only. They never confirm or execute an action.
export function endpoint(text: string, config: Settings) {
  const words = text.trim().toLowerCase();
  if (!words) return config.pauseMs;
  if (
    /(?:…|\.{2,}|[,;:]|(?:^|\s)(?:y|o|pero|porque|para|de|del|en|con|a|las?|el|los|un|una|que|eh|este|and|or|but|at|the|to|with|for|um)[.!?]?)$/u.test(
      words,
    )
  )
    return config.unfinishedMs;
  if (
    /[.!?]$/u.test(words) ||
    /^(?:sí|no|confirmo|cancela|yes|cancel)$/u.test(words)
  )
    return config.completeMs;
  return config.pauseMs;
}

type Turn = {
  frame?: (pcm: Int16Array) => void;
  text: () => string;
  resolve: (value: Blob) => void;
  reject: (error: Error) => void;
  detach: () => void;
};

export class VoiceCall {
  readonly config: Settings;
  private readonly lifetime = new AbortController();
  private stateValue: CallState = "LISTENING";
  private turn?: Turn;
  private chunks: Int16Array[] = [];
  private prior: Int16Array[] = [];
  private priorSamples = 0;
  private onset: Int16Array[] = [];
  private samples = 0;
  private onsetSamples = 0;
  private quiet = 0;
  private noise = 0;
  private speaking = false;
  private echoTail = 0;
  private lastText = "";
  private stable = 0;
  private timeout?: ReturnType<typeof setTimeout>;
  private interrupt?: () => void;
  private waitForRelease = false;

  constructor(
    private readonly stopOutput: () => void,
    private readonly disconnected: (error: Error) => void,
    options: Partial<Settings> = {},
    private readonly changed: (state: CallState) => void = () => {},
  ) {
    this.config = { ...callDefaults, ...options };
    const c = this.config;
    if (
      Object.values(c).some((v) => !Number.isFinite(v) || v <= 0) ||
      ![256, 512, 1024, 2048, 4096].includes(c.frameSize) ||
      c.preRollMs > 60_000 ||
      c.maxTurnMs > 60_000 ||
      c.confidence > 1 ||
      c.noiseAdaptation > 1 ||
      c.minRms > 1 ||
      c.echoRms > 1 ||
      Math.max(c.onsetMs, c.interruptMs) >= c.maxTurnMs ||
      c.completeMs > c.pauseMs ||
      c.pauseMs > c.unfinishedMs
    )
      throw new RangeError("Invalid call settings");
  }
  get state() {
    return this.lifetime.signal.aborted ? "closed" : this.stateValue;
  }

  async connect() {
    const mic = await startWavCapture(
      this.lifetime.signal,
      false,
      this.feed,
      this.config,
    );
    void mic.result.catch((error) => this.fail(error));
  }
  private fail(error: Error) {
    if (this.lifetime.signal.aborted) return;
    this.close(error);
    this.disconnected(error);
  }
  private transition(state: CallState) {
    clearTimeout(this.timeout);
    if (this.stateValue !== state) this.changed(state);
    this.stateValue = state;
    if (
      state === "TRANSCRIBING" ||
      state === "PROCESSING" ||
      state === "ASSISTANT_SPEAKING"
    ) {
      this.timeout = setTimeout(
        () => {
          if (state === "ASSISTANT_SPEAKING") {
            this.stopOutput();
            this.playback(false);
          } else this.fail(new Error("Call processing timeout"));
        },
        state !== "ASSISTANT_SPEAKING"
          ? this.config.processingMs
          : this.config.playbackMs,
      );
    }
  }
  playback(active: boolean) {
    if (this.lifetime.signal.aborted) return;
    if (this.speaking && !active) this.echoTail = this.config.echoTailMs * 16;
    if (active) this.clearPrior();
    this.speaking = active;
    if (!this.samples)
      this.transition(active ? "ASSISTANT_SPEAKING" : "LISTENING");
  }
  processing() {
    if (!this.lifetime.signal.aborted) this.transition("PROCESSING");
  }
  recover() {
    if (!this.lifetime.signal.aborted) {
      this.interrupt = undefined;
      this.transition("RECOVERING");
    }
  }
  settled() {
    this.interrupt = undefined;
    if (this.stateValue === "PROCESSING" || this.stateValue === "TRANSCRIBING")
      this.transition("LISTENING");
  }
  private clearPrior() {
    for (const pcm of this.prior) pcm.fill(0);
    this.prior = [];
    this.priorSamples = 0;
  }
  private remember(pcm: Int16Array) {
    this.prior.push(pcm.slice());
    this.priorSamples += pcm.length;
    const limit = Math.floor(this.config.preRollMs * 16);
    while (this.priorSamples > limit) {
      const first = this.prior.shift()!;
      const cut = Math.min(first.length, this.priorSamples - limit);
      if (cut < first.length) this.prior.unshift(first.slice(cut));
      first.fill(0);
      this.priorSamples -= cut;
    }
  }
  private clearOnset() {
    for (const chunk of this.onset) chunk.fill(0);
    this.onset = [];
    this.onsetSamples = 0;
  }
  private clearTurn() {
    this.turn?.detach();
    this.turn = undefined;
    for (const chunk of this.chunks) chunk.fill(0);
    this.chunks = [];
    this.samples = this.quiet = this.stable = 0;
    this.lastText = "";
    this.clearPrior();
    this.clearOnset();
  }
  close(reason: Error = new DOMException("Call ended", "AbortError")) {
    if (this.lifetime.signal.aborted) return;
    clearTimeout(this.timeout);
    this.interrupt = undefined;
    this.lifetime.abort();
    this.turn?.reject(reason);
    this.clearTurn();
    this.stopOutput();
  }
  listen(
    signal: AbortSignal,
    frame: Turn["frame"],
    text: Turn["text"],
    interrupt?: () => void,
  ): WavCapture {
    if (this.turn || signal.aborted || this.lifetime.signal.aborted)
      throw new DOMException("Turn unavailable", "AbortError");
    this.interrupt = interrupt;
    this.waitForRelease = false;
    this.transition(this.speaking ? "ASSISTANT_SPEAKING" : "LISTENING");
    let turn!: Turn;
    const result = new Promise<Blob>((resolve, reject) => {
      const cancel = () => {
        reject(new DOMException("Turn cancelled", "AbortError"));
        this.clearTurn();
        this.interrupt = undefined;
      };
      signal.addEventListener("abort", cancel, { once: true });
      turn = {
        frame,
        text,
        resolve,
        reject,
        detach: () => signal.removeEventListener("abort", cancel),
      };
      this.turn = turn;
    });
    return {
      result,
      stop: () => {
        if (this.turn !== turn) return;
        // An explicit stop may land in the first audio block.
        if (!this.samples && this.onsetSamples) this.acceptOnset();
        if (this.samples) this.finish(true);
      },
    };
  }
  private append(pcm: Int16Array) {
    this.samples += pcm.length;
    if (this.turn?.frame) this.turn.frame(pcm);
    else this.chunks.push(pcm.slice());
  }
  private acceptOnset() {
    if (this.speaking) {
      this.transition("INTERRUPTED");
      this.stopOutput();
    }
    this.speaking = false;
    this.transition("USER_SPEAKING");
    if (this.priorSamples + this.onsetSamples <= this.config.maxTurnMs * 16)
      for (const pcm of this.prior) this.append(pcm);
    this.clearPrior();
    for (const pcm of this.onset) this.append(pcm);
    this.clearOnset();
  }
  private finish(manual = false) {
    const turn = this.turn!;
    this.waitForRelease = manual;
    this.transition("TRANSCRIBING");
    // Live STT already owns a bounded copy. Only the WAV fallback needs the recording.
    turn.resolve(
      turn.frame ? new Blob() : encodeWav(this.chunks, this.samples),
    );
    this.clearTurn();
  }
  // One block at a time, at the microphone's fixed 16 kHz mono rate.
  readonly feed = (pcm: Int16Array) => {
    if (this.lifetime.signal.aborted || !pcm.length) return;
    const c = this.config;
    let energy = 0;
    for (const value of pcm) energy += (value / 32768) ** 2;
    const rms = Math.sqrt(energy / pcm.length);
    const echo = this.speaking || this.echoTail > 0;
    this.echoTail = Math.max(0, this.echoTail - pcm.length);
    const voiced =
      rms >=
      Math.max(
        c.minRms,
        this.noise * c.noiseRatio,
        echo && !this.samples ? c.echoRms : 0,
      );
    if (
      (this.samples || voiced) &&
      this.samples + this.onsetSamples + pcm.length > c.maxTurnMs * 16
    ) {
      this.fail(new Error("Voice turn exceeds limit"));
      return;
    }
    if (!this.samples) {
      if (!voiced) {
        // Keep the beginning of a short reply even during the post-TTS guard.
        // The higher onset threshold still applies, and playback itself is excluded.
        if (!this.speaking && this.turn) {
          for (const frame of this.onset) this.remember(frame);
          this.remember(pcm);
        }
        if (!echo) this.noise += c.noiseAdaptation * (rms - this.noise);
        this.clearOnset();
        this.waitForRelease = false;
        return;
      }
      if (this.waitForRelease || (!this.turn && !this.interrupt)) return;
      this.onset.push(pcm.slice());
      this.onsetSamples += pcm.length;
      if (this.onsetSamples < (echo ? c.interruptMs : c.onsetMs) * 16) return;
      if (!this.turn) {
        // Replace the old request synchronously before delivering the first syllable.
        this.transition("INTERRUPTED");
        const restart = this.interrupt;
        this.interrupt = undefined;
        restart?.();
      }
      if (!this.turn) {
        this.clearOnset();
        return;
      }
      this.acceptOnset();
    } else {
      this.append(pcm);
      this.quiet = voiced ? 0 : this.quiet + pcm.length;
      this.transition(voiced ? "USER_SPEAKING" : "WAITING_END");
    }

    const text = this.turn!.text().trim();
    this.stable = text === this.lastText ? this.stable + pcm.length : 0;
    this.lastText = text;
    if (
      this.quiet >= endpoint(text, c) * 16 &&
      (!text || this.stable >= c.partialStableMs * 16)
    )
      this.finish();
  };
}
