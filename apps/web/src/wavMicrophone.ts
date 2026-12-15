/** Gesture-only, in-memory PCM16 mono WAV capture. No recording is persisted. */
const RATE = 16_000;
const MAX_SAMPLES = RATE * 60;
const WAV_HEADER = 44;
const MAX_BYTES = WAV_HEADER + MAX_SAMPLES * 2;

export interface WavCapture {
  /** Resolves after explicit stop or the 60-second limit, and after resources close. */
  readonly result: Promise<Blob>;
  /** Stops capture; read `result` for the WAV or an error. Idempotent. */
  stop(): void;
}

function aborted(): DOMException {
  return new DOMException("Capture cancelled", "AbortError");
}

/** Call directly from a user gesture. A host must discard results on scope/session loss. */
export async function startWavCapture(
  signal: AbortSignal,
): Promise<WavCapture> {
  if (!(signal instanceof AbortSignal))
    throw new TypeError("AbortSignal required");
  if (signal.aborted) throw aborted();
  if (
    !navigator.mediaDevices?.getUserMedia ||
    typeof AudioContext !== "function"
  )
    throw new Error("Microphone unavailable");

  let context: AudioContext | undefined;
  let stream: MediaStream | undefined;
  let onAbort: (() => void) | undefined;
  try {
    context = new AudioContext({ sampleRate: RATE });
    if (context.sampleRate !== RATE)
      throw new Error("16 kHz audio is unavailable");
    const pending = navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, sampleRate: RATE },
      video: false,
    });
    // A permission prompt may resolve after abort; dispose that late stream.
    void pending.then(
      (value) => {
        if (signal.aborted) value.getTracks().forEach((track) => track.stop());
      },
      () => {},
    );
    const cancelled = new Promise<never>((_, reject) => {
      onAbort = () => reject(aborted());
      signal.addEventListener("abort", onAbort, { once: true });
    });
    stream = await Promise.race([pending, cancelled]);
    if (signal.aborted) throw aborted();
    await Promise.race([context.resume(), cancelled]);
    if (signal.aborted) throw aborted();
    if (context.state !== "running" || !stream.getAudioTracks().length)
      throw new Error("Microphone unavailable");
    signal.removeEventListener("abort", onAbort!);
    onAbort = undefined;

    const audioContext = context;
    const audioStream = stream;
    const source = audioContext.createMediaStreamSource(audioStream);
    // One explicit input channel invokes the Web Audio mono downmix. The
    // context itself must already run at 16 kHz; no format fallback is used.
    const processor = audioContext.createScriptProcessor(4096, 1, 1);
    processor.channelCount = 1;
    processor.channelCountMode = "explicit";
    processor.channelInterpretation = "speakers";
    const mute = audioContext.createGain();
    mute.gain.value = 0;
    const chunks: Int16Array[] = [];
    let samples = 0,
      nonzero = false,
      finished = false;
    let resolveResult!: (blob: Blob) => void;
    let rejectResult!: (error: Error) => void;
    const result = new Promise<Blob>((resolve, reject) => {
      resolveResult = resolve;
      rejectResult = reject;
    });
    const finish = (error?: Error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      processor.onaudioprocess = null;
      for (const node of [source, processor, mute]) {
        try {
          node.disconnect();
        } catch {
          /* Already disconnected. */
        }
      }
      audioStream.getTracks().forEach((track) => {
        track.removeEventListener("ended", ended);
        track.stop();
      });
      void (async () => {
        const erase = () => {
          for (const chunk of chunks) chunk.fill(0);
          chunks.length = 0;
        };
        // Dispose captured samples before awaiting the device shutdown. A late
        // cancellation must never return the already-finished recording.
        const fail = async (reason: Error) => {
          erase();
          try {
            await audioContext.close();
          } catch {
            /* Device was already closed. */
          }
          rejectResult(signal.aborted ? aborted() : reason);
        };
        if (error) {
          await fail(error);
          return;
        }
        if (!samples || !nonzero) {
          await fail(new Error("Empty or silent audio"));
          return;
        }
        const bytes = WAV_HEADER + samples * 2;
        if (bytes > MAX_BYTES) {
          await fail(new Error("Audio exceeds limit"));
          return;
        }
        const buffer = new ArrayBuffer(bytes),
          view = new DataView(buffer);
        const ascii = (offset: number, value: string) => {
          for (let i = 0; i < value.length; i++)
            view.setUint8(offset + i, value.charCodeAt(i));
        };
        ascii(0, "RIFF");
        view.setUint32(4, bytes - 8, true);
        ascii(8, "WAVE");
        ascii(12, "fmt ");
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 1, true);
        view.setUint32(24, RATE, true);
        view.setUint32(28, RATE * 2, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        ascii(36, "data");
        view.setUint32(40, samples * 2, true);
        let offset = WAV_HEADER;
        for (const chunk of chunks)
          for (const sample of chunk) {
            view.setInt16(offset, sample, true);
            offset += 2;
          }
        erase();
        const blob = new Blob([buffer], { type: "audio/wav" });
        new Uint8Array(buffer).fill(0);
        try {
          await audioContext.close();
        } catch {
          /* Device was already closed. */
        }
        if (signal.aborted) {
          rejectResult(aborted());
          return;
        }
        resolveResult(blob);
      })();
    };
    const cancel = () => finish(aborted());
    const ended = () => finish(new Error("Microphone ended"));
    const timer = setTimeout(() => finish(), 60_000);
    audioStream
      .getAudioTracks()
      .forEach((track) =>
        track.addEventListener("ended", ended, { once: true }),
      );
    signal.addEventListener("abort", cancel, { once: true });
    processor.onaudioprocess = (event) => {
      if (finished) return;
      const input = event.inputBuffer.getChannelData(0);
      if (input.length > MAX_SAMPLES - samples) {
        finish(new Error("Audio exceeds limit"));
        return;
      }
      const count = input.length;
      const pcm = new Int16Array(count);
      for (let i = 0; i < count; i++) {
        const value = input[i];
        if (!Number.isFinite(value)) {
          pcm.fill(0);
          finish(new Error("Invalid audio"));
          return;
        }
        const clamped = Math.max(-1, Math.min(1, value));
        pcm[i] =
          clamped < 0
            ? Math.round(clamped * 32768)
            : Math.round(clamped * 32767);
        if (pcm[i] !== 0) nonzero = true;
      }
      if (count) {
        chunks.push(pcm);
        samples += count;
      }
      if (samples >= MAX_SAMPLES) finish();
    };
    source.connect(processor);
    processor.connect(mute);
    mute.connect(audioContext.destination);
    if (signal.aborted) cancel();
    return { result, stop: () => finish() };
  } catch (error) {
    if (onAbort) signal.removeEventListener("abort", onAbort);
    stream?.getTracks().forEach((track) => track.stop());
    if (context && context.state !== "closed") {
      try {
        await context.close();
      } catch {
        /* Already closed. */
      }
    }
    throw error;
  }
}
