import type { NluExecution } from "./nlu-python-worker.js";
import { currentExecution } from "./nlu-python-worker.js";

/** Experimental host-side execution, not an admission or promotion policy.
 * A retry is possible only for a completed, explicitly classified attempt;
 * exceptions and ambiguous results never qualify. The host must ensure that
 * attempts do not commit domain mutations and that this lease is fenced by the
 * coordinator. execution.isCurrent must also revalidate actor, session and
 * owner/link before every attempt and delivery. This module does not acquire
 * or release a global slot. */
export type TextAttempt<T> =
  | { status: "ok"; value: T }
  | { status: "transient"; reason: string }
  | { status: "failed" };

export async function executeTextCandidate<T>(
  execution: NluExecution,
  attempt: (execution: NluExecution) => Promise<TextAttempt<T>>,
  retryAllowed: (reason: string) => boolean,
  dispose: (value: T) => void,
): Promise<{ status: "ok"; value: T } | { status: "unavailable" }> {
  const unavailable = { status: "unavailable" } as const;
  const controller = new AbortController();
  const signal = AbortSignal.any([execution.signal, controller.signal]);
  const scoped: NluExecution = {
    deadline: execution.deadline,
    signal,
    isCurrent: () => execution.isCurrent(),
  };
  const remaining = execution.deadline - Date.now();
  if (!Number.isSafeInteger(remaining) || remaining <= 0 || remaining > 60_000)
    return unavailable;
  const timer = setTimeout(() => controller.abort(), remaining);
  timer.unref();
  try {
    for (let number = 0; number < 2; number++) {
      if (!(await currentExecution(scoped))) return unavailable;
      // Await actual completion even after cancellation: a host must not infer
      // that the worker stopped just because its deadline or signal fired.
      const result = await attempt(scoped);
      if (!(await currentExecution(scoped))) {
        if (result.status === "ok") dispose(result.value);
        return unavailable;
      }
      if (result.status === "ok") return result;
      if (
        result.status !== "transient" ||
        number !== 0 ||
        !retryAllowed(result.reason)
      )
        return unavailable;
    }
    return unavailable;
  } catch {
    return unavailable;
  } finally {
    clearTimeout(timer);
  }
}
