import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { pythonJsonWorker, type NluExecution } from "./nlu-python-worker.js";

// Canonical WAV header plus 60 seconds of mono PCM16 at 16 kHz.
const maxWavBytes = 44 + 60 * 16000 * 2;
const maxChunkBytes = 65536;
const result = z.union([
  z.strictObject({ status: z.enum(["invalid", "unavailable"]) }),
  z.strictObject({
    status: z.literal("review_required"),
    confidence: z.number().min(0).max(1).optional(),
    text: z
      .string()
      .min(1)
      .max(1024)
      .refine(
        (text) =>
          text.trim() === text &&
          Array.from(text).length <= 512 &&
          !/[\r\n]/.test(text),
      ),
  }),
]);
type SttResult = z.infer<typeof result>;
const unavailable = { status: "unavailable" } as const;

export type WavTranscription = (
  audio: Readable,
  execution: NluExecution,
) => Promise<unknown>;

export type LiveTranscription = (
  audio: Readable,
  execution: NluExecution,
  partial: (text: string) => void,
) => Promise<unknown>;

export function pythonLiveTranscription(
  executable: string,
  source: string,
  model: string,
): LiveTranscription {
  const run = pythonJsonWorker(executable, source, "stt_live_turn", {
    AGENDA_STT_MODEL: model,
  });
  return async (audio, execution, partial) => {
    const result = await run(
      execution,
      (stdin) => pipeline(audio, stdin, { signal: execution.signal }),
      partial,
    );
    return parseSttOutput(result);
  };
}

export function pythonWavTranscription(
  executable: string,
  source: string,
  model: string,
): WavTranscription {
  const run = pythonJsonWorker(executable, source, "stt_turn", {
    AGENDA_STT_MODEL: model,
  });
  return async (audio, execution): Promise<SttResult> => {
    let bytes = 0;
    let invalid = false;
    const limit = new Transform({
      writableObjectMode: true,
      transform(chunk: unknown, _encoding, done) {
        if (
          !Buffer.isBuffer(chunk) ||
          chunk.length === 0 ||
          chunk.length > maxChunkBytes ||
          bytes + chunk.length > maxWavBytes
        ) {
          invalid = true;
          done(new Error("Invalid WAV stream bounds"));
          return;
        }
        bytes += chunk.length;
        done(null, chunk);
      },
    });
    const stopAudio = () => {
      audio.destroy();
    };
    execution.signal.addEventListener("abort", stopAudio, { once: true });
    try {
      if (execution.signal.aborted) return unavailable;
      const response = await run(execution, (stdin) =>
        pipeline(audio, limit, stdin),
      );
      if (invalid) return { status: "invalid" };
      return parseSttOutput(response);
    } finally {
      // Includes a cancellation before the child starts consuming stdin.
      execution.signal.removeEventListener("abort", stopAudio);
      stopAudio();
      limit.destroy();
    }
  };
}

export function parseSttOutput(response: unknown): SttResult {
  const parsed = result.safeParse(response);
  return parsed.success ? parsed.data : unavailable;
}
