import { createConnection } from "node:net";
import {
  hasSafeRetryEvidence,
  type SafeRetryEvidence,
} from "./nlu-queue-policy.js";

/** Isolated admission experiment only. No worker, dispatch or production runtime. */
export interface NluAdmissionRedis {
  eval(
    script: string,
    keys: readonly string[],
    args: readonly string[],
  ): Promise<unknown>;
}

/** Local synthetic Redis adapter. The port is only reachable through loopback;
 * this host accepts no network URLs, credentials, or arbitrary Redis commands. */
export function createLoopbackNluRedisEvaluator(
  port: number,
): NluAdmissionRedis {
  if (!Number.isInteger(port) || port < 1024 || port > 65_535)
    throw new RangeError("Expected a loopback Redis port");

  return {
    eval(script, keys, args) {
      if (script !== NLU_ADMISSION_LUA && script !== NLU_WORKER_LUA)
        return Promise.reject(new Error("Unexpected local Redis script"));
      const request = ["EVAL", script, String(keys.length), ...keys, ...args];
      const encoded = request.map(
        (part) => "$" + Buffer.byteLength(part) + "\r\n" + part + "\r\n",
      );
      const command = "*" + request.length + "\r\n" + encoded.join("");

      return new Promise((resolve, reject) => {
        const socket = createConnection({ host: "127.0.0.1", port }, () =>
          socket.write(command),
        );
        const fail = () => {
          clearTimeout(timeout);
          socket.destroy();
          reject(new Error("Unavailable local Redis evaluator"));
        };
        const timeout = setTimeout(fail, 2000);
        let response = Buffer.alloc(0);
        socket.on("data", (chunk: Buffer) => {
          if (response.length + chunk.length > 2048) return fail();
          response = Buffer.concat([response, chunk]);
          try {
            const decoded = readRedisEvalReply(response, 0);
            if (!decoded) return;
            if (decoded.end !== response.length) return fail();
            clearTimeout(timeout);
            socket.destroy();
            resolve(decoded.value);
          } catch {
            fail();
          }
        });
        socket.on("error", fail);
        socket.on("end", fail);
        socket.on("close", () => clearTimeout(timeout));
      });
    },
  };
}

type RedisEvalValue = string | number | RedisEvalValue[];
function readRedisEvalReply(
  response: Buffer,
  start: number,
  nested = false,
): { value: RedisEvalValue; end: number } | undefined {
  const headerEnd = response.indexOf("\r\n", start);
  if (headerEnd < 0) return;
  const tag = response[start];
  const header = response.toString("ascii", start + 1, headerEnd);
  const body = headerEnd + 2;
  if (tag === 43) return { value: header, end: body };
  if (!/^(0|[1-9]\d*)$/.test(header)) throw new Error("Invalid Redis reply");
  const amount = Number(header);
  if (!Number.isSafeInteger(amount)) throw new Error("Invalid Redis size");
  if (tag === 58) return { value: amount, end: body };
  if (tag === 36 && amount <= 256) {
    const end = body + amount;
    if (response.length < end + 2) return;
    if (response[end] !== 13 || response[end + 1] !== 10)
      throw new Error("Invalid Redis bulk reply");
    return { value: response.toString("utf8", body, end), end: end + 2 };
  }
  if (tag === 42 && !nested && amount <= 4) {
    let end = body;
    const value: RedisEvalValue[] = [];
    for (let index = 0; index < amount; index++) {
      const entry = readRedisEvalReply(response, end, true);
      if (!entry) return;
      value.push(entry.value);
      end = entry.end;
    }
    return { value, end };
  }
  throw new Error("Unexpected Redis reply");
}

// Keep admitted IDs for both 60-second processing windows and the 15-minute
// terminal window. The active marker is retained until the worker stops.
export const NLU_ADMISSION_LUA = `
local clock = redis.call('TIME')
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
local retention = 1020000
local expired = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', now - 60000)
for _, id in ipairs(expired) do
  redis.call('ZREM', KEYS[1], id)
  redis.call('HDEL', KEYS[2], id)
end
redis.call('ZREMRANGEBYSCORE', KEYS[3], '-inf', now)
if redis.call('ZSCORE', KEYS[3], ARGV[1]) or
   redis.call('HGET', KEYS[2], 'active-id') == ARGV[1] then return 'duplicate' end
if redis.call('ZCARD', KEYS[3]) >= 1000 then return 'history-limit' end
if redis.call('ZCARD', KEYS[1]) >= 20 then return 'global-limit' end
local count, greatest = 0, 0
for _, id in ipairs(redis.call('ZRANGE', KEYS[1], 0, -1)) do
  local entry = redis.call('HGET', KEYS[2], id)
  if not entry then return 'invalid' end
  local account, ordinalText = string.match(entry, '^([^:]+):(%d+)$')
  local ordinal = tonumber(ordinalText)
  if not account or #account ~= 36 or not ordinal or ordinal < 1 then return 'invalid' end
  if account == ARGV[2] then count = count + 1 end
  greatest = math.max(greatest, ordinal)
end
if count >= 5 then return 'account-limit' end
redis.call('ZADD', KEYS[1], now, ARGV[1])
redis.call('HSET', KEYS[2], ARGV[1], ARGV[2] .. ':' .. (greatest + 1))
redis.call('ZADD', KEYS[3], now + retention, ARGV[1])
redis.call('PEXPIRE', KEYS[3], retention)
return 'admitted'
`;

// Only a matching worker can relinquish the slot after it has stopped. A
// processing timeout invalidates its output but never releases the slot.
export const NLU_WORKER_LUA = `
local clock = redis.call('TIME')
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
local active = redis.call('HMGET', KEYS[3], 'id', 'grant', 'deadline', 'started', 'retried', 'account', 'cancelled')
if ARGV[1] == 'cancel' then
  local id, account = ARGV[2], ARGV[3]
  if active[1] == id then
    if active[6] ~= account then return 'not-found' end
    redis.call('HSET', KEYS[3], 'cancelled', '1')
    return 'cancellation-pending'
  end
  local entry = redis.call('HGET', KEYS[2], id)
  if not entry or string.sub(entry, 1, 36) ~= account then return 'not-found' end
  local admitted = tonumber(redis.call('ZSCORE', KEYS[1], id))
  redis.call('ZREM', KEYS[1], id)
  redis.call('HDEL', KEYS[2], id)
  if not admitted or now < admitted or now - admitted >= 60000 then return 'not-found' end
  return 'cancelled'
end
if ARGV[1] ~= 'claim' and ARGV[1] ~= 'claim-local' then
  if not active[1] or active[1] ~= ARGV[2] or active[2] ~= ARGV[3] then
    return 'stale'
  end
  if ARGV[1] == 'can-publish' or ARGV[1] == 'retry-stopped' then
    if active[7] == '1' then return 'cancelled' end
    local deadline, started = tonumber(active[3]), tonumber(active[4])
    if not deadline or not started or now < started or now >= deadline then return 'expired' end
    if ARGV[1] == 'can-publish' then return 'current' end
    if active[5] ~= '0' then return 'retry-used' end
    if not ARGV[4] or ARGV[4] == ARGV[3] then return 'invalid' end
    redis.call('HSET', KEYS[3], 'grant', ARGV[4], 'retried', '1')
    return {'retried', deadline}
  end
  if ARGV[1] ~= 'stopped' then return 'invalid' end
  redis.call('HDEL', KEYS[2], 'active-id')
  redis.call('DEL', KEYS[3])
  return 'released'
end
local function availableLocally(id)
  for index = 3, #ARGV do
    if ARGV[index] == id then return true end
  end
  return false
end
if active[1] then
  -- A repeated local request may recover only its own concession. Return the
  -- original deadline even after expiry so its holder can confirm no worker ran.
  if ARGV[1] == 'claim-local' and active[2] == ARGV[2] and availableLocally(active[1]) then
    local deadline = tonumber(active[3])
    if not deadline then return 'invalid' end
    return {active[1], deadline}
  end
  return 'busy'
end

local expired = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', now - 60000)
for _, id in ipairs(expired) do
  redis.call('ZREM', KEYS[1], id)
  redis.call('HDEL', KEYS[2], id)
end
local pending = redis.call('ZRANGE', KEYS[1], 0, -1)
local id, account, oldest, firstOrdinal
for _, candidate in ipairs(pending) do
  local entry = redis.call('HGET', KEYS[2], candidate)
  if not entry then return 'invalid' end
  local owner, ordinalText = string.match(entry, '^([^:]+):(%d+)$')
  local ordinal = tonumber(ordinalText)
  if not owner or #owner ~= 36 or not ordinal or ordinal < 1 then return 'invalid' end
  local served = tonumber(redis.call('ZSCORE', KEYS[4], owner)) or 0
  if not oldest or served < oldest or (served == oldest and ordinal < firstOrdinal) then
    id, account, oldest, firstOrdinal = candidate, owner, served, ordinal
  end
end
if not id then return 'empty' end
if ARGV[1] == 'claim-local' and not availableLocally(id) then
  return 'deferred'
end
local latest = redis.call('ZREVRANGE', KEYS[4], 0, 0, 'WITHSCORES')
local sequence = (tonumber(latest[2]) or 0) + 1
local deadline = now + 60000
redis.call('HSET', KEYS[3], 'id', id, 'grant', ARGV[2],
           'deadline', deadline, 'started', now, 'retried', '0',
           'account', account, 'cancelled', '0')
redis.call('HSET', KEYS[2], 'active-id', id)
redis.call('ZADD', KEYS[4], sequence, account)
redis.call('ZREM', KEYS[1], id)
redis.call('HDEL', KEYS[2], id)
return {id, deadline}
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

/** All keys share one hash tag; namespace is a fresh lab-run UUID.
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
  const workerKeys = [
    keys[0],
    keys[1],
    `${prefix}:active`,
    `${prefix}:account-order`,
  ];
  async function workerResult(
    action: "can-publish" | "stopped",
    jobId: string,
    grantId: string,
  ) {
    if (!uuid.test(jobId) || !uuid.test(grantId))
      throw new TypeError("Expected opaque UUIDs");
    return redis.eval(NLU_WORKER_LUA, workerKeys, [action, jobId, grantId]);
  }
  return {
    async claim(grantId: string, localJobIds?: readonly string[]) {
      if (!uuid.test(grantId))
        throw new TypeError("Expected an opaque grant UUID");
      if (
        localJobIds &&
        (localJobIds.length > 20 || localJobIds.some((id) => !uuid.test(id)))
      )
        throw new TypeError("Expected at most 20 opaque pending job UUIDs");
      // Keep the global order. An instance without the selected text must not
      // remove the job or move its account to the end of the rotation.
      const args = localJobIds
        ? ["claim-local", grantId, ...localJobIds]
        : ["claim", grantId];
      const reply = await redis.eval(NLU_WORKER_LUA, workerKeys, args);
      if (reply === "busy" || reply === "empty" || reply === "deferred")
        return { status: reply } as const;
      if (
        !Array.isArray(reply) ||
        reply.length !== 2 ||
        typeof reply[0] !== "string" ||
        !uuid.test(reply[0]) ||
        !Number.isSafeInteger(reply[1]) ||
        reply[1] <= 0 ||
        (localJobIds && !localJobIds.includes(reply[0]))
      )
        throw new Error("Invalid claim result");
      return {
        status: "claimed" as const,
        jobId: reply[0],
        deadlineMs: reply[1] as number,
      };
    },
    /** The caller must establish the opaque account's authority before cancelling. */
    async cancel(jobId: string, accountId: string) {
      if (!uuid.test(jobId) || !uuid.test(accountId))
        throw new TypeError("Expected opaque UUIDs");
      const reply = await redis.eval(NLU_WORKER_LUA, workerKeys, [
        "cancel",
        jobId,
        accountId,
      ]);
      if (
        reply === "not-found" ||
        reply === "cancelled" ||
        reply === "cancellation-pending"
      )
        return reply;
      throw new Error("Invalid cancellation result");
    },
    async canPublish(jobId: string, grantId: string) {
      const reply = await workerResult("can-publish", jobId, grantId);
      if (
        reply === "current" ||
        reply === "expired" ||
        reply === "stale" ||
        reply === "cancelled"
      )
        return reply;
      throw new Error("Invalid worker result");
    },
    /** Retry in the same slot only after trusted worker-stop and authorization evidence. */
    async retryAfterStop(
      jobId: string,
      grantId: string,
      nextGrantId: string,
      evidence: SafeRetryEvidence,
    ) {
      if (
        !uuid.test(jobId) ||
        !uuid.test(grantId) ||
        !uuid.test(nextGrantId) ||
        grantId === nextGrantId
      )
        throw new TypeError("Expected distinct opaque execution grants");
      if (!hasSafeRetryEvidence(evidence)) return { status: "denied" as const };
      const reply = await redis.eval(NLU_WORKER_LUA, workerKeys, [
        "retry-stopped",
        jobId,
        grantId,
        nextGrantId,
      ]);
      if (
        reply === "stale" ||
        reply === "expired" ||
        reply === "retry-used" ||
        reply === "cancelled"
      )
        return { status: reply };
      if (
        Array.isArray(reply) &&
        reply.length === 2 &&
        reply[0] === "retried" &&
        typeof reply[1] === "number" &&
        Number.isSafeInteger(reply[1]) &&
        reply[1] > 0
      )
        return { status: "retried" as const, deadlineMs: reply[1] };
      throw new Error("Invalid retry result");
    },
    async confirmStopped(jobId: string, grantId: string) {
      const reply = await workerResult("stopped", jobId, grantId);
      if (reply === "released" || reply === "stale") return reply;
      throw new Error("Invalid worker result");
    },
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
