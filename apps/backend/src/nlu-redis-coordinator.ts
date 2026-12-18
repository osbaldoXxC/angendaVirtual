/** Isolated admission experiment only. No worker, dispatch or production runtime. */
export interface NluAdmissionRedis {
  eval(
    script: string,
    keys: readonly string[],
    args: readonly string[],
  ): Promise<unknown>;
}

// Fixed-size pending state plus a bounded lifetime ID registry. Once the latter
// fills, this experiment fails closed; it never silently permits ID reuse.
export const NLU_ADMISSION_LUA = `
local clock = redis.call('TIME')
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
local expired = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', now - 60000)
for _, id in ipairs(expired) do
  redis.call('ZREM', KEYS[1], id)
  redis.call('HDEL', KEYS[2], id)
end
if redis.call('SISMEMBER', KEYS[3], ARGV[1]) == 1 then return 'duplicate' end
if redis.call('SCARD', KEYS[3]) >= 1000 then return 'history-limit' end
if redis.call('ZCARD', KEYS[1]) >= 20 then return 'global-limit' end
local count = 0
for _, account in ipairs(redis.call('HVALS', KEYS[2])) do
  if account == ARGV[2] then count = count + 1 end
end
if count >= 5 then return 'account-limit' end
redis.call('ZADD', KEYS[1], now, ARGV[1])
redis.call('HSET', KEYS[2], ARGV[1], ARGV[2])
redis.call('SADD', KEYS[3], ARGV[1])
return 'admitted'
`;

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
type Admission =
  "admitted" | "duplicate" | "history-limit" | "global-limit" | "account-limit";
const results = new Set<Admission>([
  "admitted",
  "duplicate",
  "history-limit",
  "global-limit",
  "account-limit",
]);

/** All three keys share one hash tag; namespace is a fresh lab-run UUID.
 * IDs are opaque random UUIDs only: no text, audio, identity or credentials.
 * The injected evaluator must provide a single atomic Redis EVAL invocation.
 */
export function createNluAdmissionExperiment(
  redis: NluAdmissionRedis,
  namespace: string,
) {
  if (!uuid.test(namespace))
    throw new TypeError("Expected a synthetic UUID namespace");
  const prefix = `nlu-lab:{${namespace}}`;
  const keys = [`${prefix}:pending`, `${prefix}:accounts`, `${prefix}:seen`];
  return {
    async admit(jobId: string, accountId: string): Promise<Admission> {
      if (!uuid.test(jobId) || !uuid.test(accountId))
        throw new TypeError("Expected opaque UUIDs");
      const result = await redis.eval(NLU_ADMISSION_LUA, keys, [
        jobId,
        accountId,
      ]);
      if (typeof result !== "string" || !results.has(result as Admission))
        throw new Error("Invalid admission result");
      return result as Admission;
    },
  };
}
