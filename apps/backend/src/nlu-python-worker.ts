import { spawn } from "node:child_process";
import { isAbsolute } from "node:path";
import type { Writable } from "node:stream";
import { nluStoppedBeforeInference } from "./nlu-queue-policy.js";

/** Private server-side inference only. The coordinator owns admission, the
 * original deadline and the slot. Cancellation is complete only after close. */
export interface NluExecution {
  readonly deadline: number;
  readonly signal: AbortSignal;
  isCurrent(): Promise<boolean>;
}
export type TextInference = (
  text: string,
  execution: NluExecution,
) => Promise<unknown>;

export async function currentExecution(
  execution: NluExecution,
): Promise<boolean> {
  const live = () =>
    !execution.signal.aborted &&
    Number.isSafeInteger(execution.deadline) &&
    execution.deadline > Date.now() &&
    execution.deadline - Date.now() <= 60000;
  try {
    return live() && (await execution.isCurrent()) === true && live();
  } catch {
    return false;
  }
}

/** Process lifecycle shared by NLU and STT. Only server configuration
 * supplies module and environment. Wait for actual subprocess closure. */
export function pythonJsonWorker(
  executable: string,
  source: string,
  module:
    | "text_turn"
    | "stt_turn"
    | "stt_live_turn"
    | "voice_learning"
    | "subword_turn"
    | "family_turn"
    | "int8_turn"
    | "quoted_turn"
    | "refusal_turn"
    | "dialogue_turn"
    | "civil_turn"
    | "short_civil_turn"
    | "integral_turn"
    | "clock_turn",
  config: { LOCALAPPDATA: string } | { AGENDA_STT_MODEL: string },
) {
  if (![executable, source, ...Object.values(config)].every(isAbsolute)) {
    throw new Error("Absolute server paths required");
  }
  return async (
    execution: NluExecution,
    write: (stdin: Writable) => Promise<void> | void,
    onPartial?: (text: string) => void,
  ) => {
    if (!(await currentExecution(execution))) return null;
    const response = await new Promise<unknown>((resolve) => {
      const child = spawn(
        executable,
        ["-P", "-s", "-B", "-m", "agenda_nlu." + module],
        {
          shell: false,
          windowsHide: true,
          stdio: ["pipe", "pipe", "ignore"],
          env: {
            SYSTEMROOT: process.env.SYSTEMROOT,
            TEMP: process.env.TEMP,
            TMP: process.env.TMP,
            PYTHONPATH: source,
            ...config,
            PYTHONIOENCODING: "utf-8",
            OMP_NUM_THREADS: "1",
            MKL_NUM_THREADS: "1",
          },
        },
      );
      let failed = false,
        retryableStartFailure = false,
        size = 0;
      const chunks: Buffer[] = [];
      let remainder = "";
      let final: unknown;
      const stop = () => {
        failed = true;
        if (child.exitCode === null && child.signalCode === null)
          child.kill("SIGKILL");
      };
      const timeout = setTimeout(
        stop,
        Math.max(0, execution.deadline - Date.now()),
      );
      execution.signal.addEventListener("abort", stop, { once: true });
      child.on("error", (error: NodeJS.ErrnoException) => {
        failed = true;
        retryableStartFailure =
          module !== "stt_turn" &&
          module !== "stt_live_turn" &&
          child.pid === undefined &&
          error.code === "EAGAIN";
      });
      child.stdin.on("error", stop);
      child.stdout.on("error", stop);
      child.stdout.on("data", (chunk: Buffer) => {
        // Local adapter bound, well above the JSON for five 512-character inputs.
        size += chunk.length;
        if (size > (onPartial ? 1024 * 1024 : 65536)) stop();
        if (failed) return;
        if (!onPartial) {
          chunks.push(chunk);
          return;
        }
        // The live worker emits ASCII JSON lines, with one terminal object.
        const lines = (remainder + chunk.toString("ascii")).split("\n");
        remainder = lines.pop() ?? "";
        if (remainder.length > 8192) stop();
        for (const line of lines) {
          try {
            const value = JSON.parse(line);
            if (final !== undefined) return stop();
            if (value?.status === "partial") {
              if (
                typeof value.text !== "string" ||
                Array.from(value.text).length > 512 ||
                /[\r\n]/u.test(value.text)
              )
                return stop();
              if (!execution.signal.aborted) onPartial(value.text);
            } else final = value;
          } catch {
            return stop();
          }
        }
      });
      child.once("close", (code) => {
        clearTimeout(timeout);
        execution.signal.removeEventListener("abort", stop);
        if (execution.signal.aborted || Date.now() >= execution.deadline)
          return resolve(null);
        if (retryableStartFailure) return resolve(nluStoppedBeforeInference);
        if (failed || code !== 0) return resolve(null);
        if (onPartial) return resolve(remainder ? null : final);
        try {
          resolve(
            JSON.parse(
              new TextDecoder("utf-8", { fatal: true }).decode(
                Buffer.concat(chunks),
              ),
            ),
          );
        } catch {
          resolve(null);
        }
      });
      if (execution.signal.aborted) stop();
      else {
        Promise.resolve()
          .then(() => {
            if (!failed && !execution.signal.aborted) return write(child.stdin);
          })
          .catch(stop);
      }
    }).catch(() => null);
    return response && (await currentExecution(execution)) ? response : null;
  };
}

/** Configured once by the trusted host. The utterance is the sole payload. */
export function pythonTextInference(
  executable: string,
  source: string,
  localAppData: string,
  variant:
    | "baseline"
    | "experimental-subwords"
    | "experimental-families"
    | "experimental-int8"
    | "experimental-titles-int8"
    | "experimental-refusals-int8"
    | "experimental-dialogue-int8"
    | "experimental-civil-int8"
    | "experimental-short-civil-int8"
    | "experimental-integral-int8"
    | "experimental-clock-int8" = "baseline",
): TextInference {
  const module =
    variant === "experimental-clock-int8"
      ? "clock_turn"
      : variant === "experimental-integral-int8"
        ? "integral_turn"
        : variant === "experimental-short-civil-int8"
          ? "short_civil_turn"
          : variant === "experimental-civil-int8"
            ? "civil_turn"
            : variant === "experimental-dialogue-int8"
              ? "dialogue_turn"
              : variant === "experimental-refusals-int8"
                ? "refusal_turn"
                : variant === "experimental-titles-int8"
                  ? "quoted_turn"
                  : variant === "experimental-int8"
                    ? "int8_turn"
                    : variant === "experimental-families"
                      ? "family_turn"
                      : variant === "experimental-subwords"
                        ? "subword_turn"
                        : "text_turn";
  const run = pythonJsonWorker(executable, source, module, {
    LOCALAPPDATA: localAppData,
  });
  return async (text, execution) => {
    if (
      typeof text !== "string" ||
      text.length > 1024 ||
      Array.from(text).length > 512 ||
      !text.trim()
    )
      return null;
    return run(execution, (stdin) => {
      stdin.end(JSON.stringify({ text }), "utf8");
    });
  };
}
