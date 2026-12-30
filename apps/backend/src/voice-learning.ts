import { z } from "zod";
import { pythonJsonWorker, type NluExecution } from "./nlu-python-worker.js";

const categories = [
  "morning",
  "afternoon",
  "evening",
  "in_person",
  "virtual",
  "phone",
  "unclear",
] as const;
export const correction = z.strictObject({
  proposalId: z.uuid(),
  category: z.enum(categories),
  consent: z.literal(true),
});
export type VoiceLearning = (
  category: (typeof categories)[number],
  execution: NluExecution,
) => Promise<boolean>;

/** Local opt-in only. No identifiers, raw speech, dates of appointments or
 * transcript fields are accepted by the trainer. The coordinator serializes
 * these runs with STT and NLU. Buckets are volatile and expire within 30 days. */
export function localVoiceLearning(
  executable: string,
  source: string,
  candidateDirectory: string,
): VoiceLearning {
  const run = pythonJsonWorker(executable, source, "voice_learning", {
    LOCALAPPDATA: candidateDirectory,
  });
  const days = new Map<number, number[]>();
  return async (category, execution) => {
    const index = categories.indexOf(category);
    if (index < 0) return false;
    const day = Math.floor(Date.now() / 86400000);
    for (const key of days.keys())
      if (key <= day - 30 || key > day) days.delete(key);
    const counts = categories.map(() => 0);
    for (const bucket of days.values())
      bucket.forEach((n, i) => {
        counts[i] += n;
      });
    counts[index]++;
    const result = await run(execution, (stdin) => {
      stdin.end(
        JSON.stringify(
          Object.fromEntries(
            categories.map((name, i) => [name, Math.min(100, counts[i])]),
          ),
        ),
      );
    });
    if (
      !result ||
      typeof result !== "object" ||
      !("status" in result) ||
      result.status !== "evaluated"
    )
      return false;
    const bucket = days.get(day) ?? categories.map(() => 0);
    bucket[index] = Math.min(100, bucket[index] + 1);
    days.set(day, bucket);
    return true;
  };
}
