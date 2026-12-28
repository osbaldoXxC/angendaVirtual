import { encodeWav, startWavCapture, type WavCapture } from "./wavMicrophone";

export const callDefaults = {
  frameSize: 1024,
  disabledMs: 10_000,
  minRms: 0.012,
  noiseRatio: 2.6,
  noiseAdaptation: 0.08,
  echoRms: 0.038,
  echoTailMs: 220,
  onsetMs: 120,
  interruptMs: 155,
  completeMs: 850,
  pauseMs: 1750,
  unfinishedMs: 3200,
  partialStableMs: 450,
  maxTurnMs: 60_000,
  processingMs: 45_000,
  playbackMs: 60_000,
  retryMs: 1800,
  confidence: 0.85,
};
type Settings = typeof callDefaults;
export type CallState =
  "listening" | "capturing" | "pausing" | "processing" | "speaking" | "closed";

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
  private stateValue: CallState = "listening";
  private turn?: Turn;
  private chunks: Int16Array[] = [];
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
  ) {
    this.config = { ...callDefaults, ...options };
    const c = this.config;
    if (
      Object.values(c).some((v) => !Number.isFinite(v) || v <= 0) ||
      ![256, 512, 1024, 2048, 4096].includes(c.frameSize) ||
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
    return this.stateValue;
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
    this.stateValue = state;
    if (state === "processing" || state === "speaking") {
      this.timeout = setTimeout(
        () => {
          if (state === "speaking") {
            this.stopOutput();
            this.playback(false);
          } else this.fail(new Error("Call processing timeout"));
        },
        state === "processing"
          ? this.config.processingMs
          : this.config.playbackMs,
      );
    }
  }
  playback(active: boolean) {
    if (this.lifetime.signal.aborted) return;
    if (this.speaking && !active) this.echoTail = this.config.echoTailMs * 16;
    this.speaking = active;
    if (!this.samples) this.transition(active ? "speaking" : "listening");
  }
  settled() {
    this.interrupt = undefined;
    if (this.stateValue === "processing") this.transition("listening");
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
    this.clearOnset();
  }
  close(reason: Error = new DOMException("Call ended", "AbortError")) {
    if (this.lifetime.signal.aborted) return;
    this.transition("closed");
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
    this.transition(this.speaking ? "speaking" : "listening");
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
    if (this.speaking) this.stopOutput();
    this.speaking = false;
    this.transition("capturing");
    for (const pcm of this.onset) this.append(pcm);
    this.clearOnset();
  }
  private finish(manual = false) {
    const turn = this.turn!;
    this.waitForRelease = manual;
    this.transition("processing");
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
      this.transition(voiced ? "capturing" : "pausing");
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
