import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type ServerOptions } from "node:https";
import { isIP } from "node:net";
import { isAbsolute } from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { createResendPostgresAdmissionApplication } from "./connected-application.js";
import type { AuthHttpChannel } from "./auth-http-boundary.js";
import type { IdentityAdmissionPolicies } from "./identity-admission.js";
import type { ApprovalAdmissionPolicies } from "./approval-admission.js";
import { createVerifiedPasswordRangeReader } from "./verified-password-ranges.js";
import {
  createMlTextRuntime,
  startMlRetentionMaintenance,
} from "./ml-coordinator.js";
import {
  createLoopbackNluRedisEvaluator,
  createNluAdmissionExperiment,
} from "./nlu-redis-coordinator.js";
import { pythonTextInference } from "./nlu-python-worker.js";
import {
  pythonLiveTranscription,
  pythonWavTranscription,
} from "./stt-python-worker.js";

type ApplicationInput = Omit<
  Parameters<typeof createResendPostgresAdmissionApplication>[0],
  "mlTextRuntime"
>;
type LocalNluInput = Omit<
  Parameters<typeof createMlTextRuntime>[0],
  "prisma" | "clock"
>;

/** The local listener owns the lifetime of HTTP, NLU and its database client.
 * Fixtures can supply an already guarded Prisma client through the same entry. */
export async function startAgendaServer({
  application,
  tls,
  host,
  port,
  nlu,
}: {
  application: ApplicationInput;
  tls: ServerOptions;
  host: string;
  port: number;
  nlu?: LocalNluInput;
}) {
  if (host !== "127.0.0.1" && host !== "::1")
    throw new Error("Bind configuration unavailable");
  if (nlu && application.channel.kind !== "web")
    throw new Error("Local text NLU requires the web channel");
  const { prisma, clock } = application;
  const runtime = nlu && createMlTextRuntime({ ...nlu, prisma, clock });
  try {
    const app = createResendPostgresAdmissionApplication({
      ...application,
      mlTextRuntime: runtime,
    });
    const server = createServer({ ...tls, minVersion: "TLSv1.2" }, app);
    await prisma.$connect();
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, () => {
        server.removeListener("error", reject);
        resolve();
      });
    });
    const stopMaintenance =
      runtime && startMlRetentionMaintenance(prisma, clock);
    let closing: Promise<void> | undefined;
    return {
      server,
      close() {
        return (closing ??= (async () => {
          const stopHttp = new Promise<void>((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
          });
          const stopped = await Promise.allSettled([
            stopHttp,
            stopMaintenance && stopMaintenance(),
          ]);
          try {
            await runtime?.close();
          } finally {
            await prisma.$disconnect();
          }
          for (const result of stopped)
            if (result.status === "rejected") throw result.reason;
        })());
      },
    };
  } catch (error) {
    await runtime?.close().catch(() => {});
    await prisma.$disconnect().catch(() => {});
    throw error;
  }
}

function required(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() !== value)
    throw new Error("Required configuration unavailable");
  return value;
}
function path(name: string): string {
  const value = required(name);
  if (!isAbsolute(value)) throw new Error("Required configuration unavailable");
  return value;
}
function key(name: string): Buffer {
  const value = required(name);
  if (!/^(?:[a-f0-9]{2}){32,}$/i.test(value))
    throw new Error("Required configuration unavailable");
  return Buffer.from(value, "hex");
}
function positive(name: string, maximum: number): number {
  const value = required(name);
  if (!/^[1-9][0-9]*$/.test(value))
    throw new Error("Required configuration unavailable");
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number > maximum)
    throw new Error("Required configuration unavailable");
  return number;
}

function opaqueNluAccount(key: Uint8Array, actorId: string): string {
  const token = createHmac("sha256", key).update(actorId).digest();
  token[6] = (token[6] & 0x0f) | 0x40;
  token[8] = (token[8] & 0x3f) | 0x80;
  const hex = token.toString("hex", 0, 16);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

async function main(): Promise<void> {
  const databaseUrl = required("DATABASE_URL");
  const parsedDatabase = new URL(databaseUrl);
  if (
    !["postgres:", "postgresql:"].includes(parsedDatabase.protocol) ||
    !parsedDatabase.hostname
  )
    throw new Error("Database configuration unavailable");
  const channelName = required("AGENDA_CHANNEL"),
    origin = required("AGENDA_HTTPS_ORIGIN");
  if (new URL(origin).origin !== origin || !origin.startsWith("https://"))
    throw new Error("Origin configuration unavailable");
  const channel: AuthHttpChannel =
    channelName === "web"
      ? { kind: "web", origin }
      : channelName === "mobile"
        ? { kind: "mobile" }
        : (() => {
            throw new Error("Channel configuration unavailable");
          })();
  const host = process.env.AGENDA_BIND_HOST ?? "127.0.0.1";
  // This entry point is restricted to local use pending operational review.
  if (!isIP(host) || (host !== "127.0.0.1" && host !== "::1"))
    throw new Error("Bind configuration unavailable");
  const port = positive("AGENDA_HTTPS_PORT", 65535);
  const manifestBytes = await readFile(path("AGENDA_PASSWORD_MANIFEST_PATH"));
  const approvedManifestDigest = required("AGENDA_PASSWORD_MANIFEST_SHA256");
  if (!/^[a-f0-9]{64}$/.test(approvedManifestDigest))
    throw new Error("Password manifest unavailable");
  const actual = createHash("sha256").update(manifestBytes).digest();
  const expected = Buffer.from(approvedManifestDigest, "hex");
  if (!timingSafeEqual(actual, expected))
    throw new Error("Password manifest unavailable");
  const manifest: unknown = JSON.parse(manifestBytes.toString("utf8"));
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest))
    throw new Error("Password manifest unavailable");
  const entries = Object.entries(manifest);
  if (
    !entries.length ||
    entries.some(
      ([prefix, digest]) =>
        !/^[A-F0-9]{5}$/.test(prefix) ||
        typeof digest !== "string" ||
        !/^[a-f0-9]{64}$/.test(digest),
    )
  )
    throw new Error("Password manifest unavailable");
  const readVerifiedRange = createVerifiedPasswordRangeReader({
    directory: path("AGENDA_PASSWORD_RANGES_DIR"),
    approvedDigests: new Map(entries as Array<[string, string]>),
    maxRangeBytes: positive("AGENDA_PASSWORD_RANGE_MAX_BYTES", 2147483647),
  });
  const policies = JSON.parse(
    await readFile(path("AGENDA_ADMISSION_POLICIES_PATH"), "utf8"),
  ) as IdentityAdmissionPolicies & { approval?: ApprovalAdmissionPolicies };
  const keys = [
    key("AGENDA_LOGIN_HMAC_HEX"),
    key("AGENDA_LOGIN_IP_HMAC_HEX"),
    key("AGENDA_REGISTRATION_HMAC_HEX"),
    key("AGENDA_RECOVERY_HMAC_HEX"),
    key("AGENDA_ADMISSION_HMAC_HEX"),
    key("AGENDA_INVITATION_HMAC_HEX"),
  ];
  const approvalKey =
    process.env.AGENDA_APPROVAL_HMAC_HEX !== undefined
      ? key("AGENDA_APPROVAL_HMAC_HEX")
      : undefined;
  if (approvalKey) keys.push(approvalKey);
  if (approvalKey && !policies.approval)
    throw new Error("Approval admission policy unavailable");
  const hasPushEncryption = process.env.AGENDA_PUSH_AES_KEY_HEX !== undefined;
  const hasPushDigest = process.env.AGENDA_PUSH_HMAC_HEX !== undefined;
  if (hasPushEncryption !== hasPushDigest)
    throw new Error("Push key configuration unavailable");
  const pushDevices =
    channel.kind === "mobile" && hasPushEncryption
      ? {
          encryptionKey: key("AGENDA_PUSH_AES_KEY_HEX"),
          digestKey: key("AGENDA_PUSH_HMAC_HEX"),
        }
      : undefined;
  if (pushDevices) {
    if (pushDevices.encryptionKey.byteLength !== 32)
      throw new Error("Push encryption key unavailable");
    keys.push(pushDevices.encryptionKey, pushDevices.digestKey);
  }
  const nluKey =
    process.env.AGENDA_NLU_TEXT_LOCAL === "1"
      ? key("AGENDA_NLU_ACCOUNT_HMAC_HEX")
      : undefined;
  if (nluKey) keys.push(nluKey);
  if (new Set(keys.map((value) => value.toString("hex"))).size !== keys.length)
    throw new Error("Independent keys required");
  const tlsKey = await readFile(path("AGENDA_TLS_KEY_PATH"));
  const tlsCert = await readFile(path("AGENDA_TLS_CERT_PATH"));
  const resend = {
    apiKey: required("RESEND_API_KEY"),
    from: required("RESEND_FROM"),
  };
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl }),
  });
  try {
    if (
      nluKey &&
      (channel.kind !== "web" ||
        parsedDatabase.hostname !== "127.0.0.1" ||
        parsedDatabase.pathname !== "/agenda_test")
    )
      throw new Error("Local NLU requires a synthetic loopback database");
    const nlu = nluKey
      ? {
          redis: createNluAdmissionExperiment(
            createLoopbackNluRedisEvaluator(
              positive("AGENDA_NLU_REDIS_PORT", 65535),
            ),
            required("AGENDA_NLU_REDIS_NAMESPACE"),
          ),
          infer: pythonTextInference(
            path("AGENDA_NLU_PYTHON_PATH"),
            path("AGENDA_NLU_SOURCE_PATH"),
            path("AGENDA_NLU_MODEL_ROOT"),
          ),
          transcribe: process.env.AGENDA_STT_MODEL_PATH
            ? pythonWavTranscription(
                path("AGENDA_NLU_PYTHON_PATH"),
                path("AGENDA_NLU_SOURCE_PATH"),
                path("AGENDA_STT_MODEL_PATH"),
              )
            : undefined,
          transcribeLive: process.env.AGENDA_STT_MODEL_PATH
            ? pythonLiveTranscription(
                path("AGENDA_NLU_PYTHON_PATH"),
                path("AGENDA_NLU_SOURCE_PATH"),
                path("AGENDA_STT_MODEL_PATH"),
              )
            : undefined,
          opaqueAccount: (actorId: string) => opaqueNluAccount(nluKey, actorId),
          ariPersonalizationEnabled:
            process.env.AGENDA_ARI_LEARNING_LOCAL === "1",
        }
      : undefined;
    const running = await startAgendaServer({
      application: {
        prisma,
        clock: () => new Date(),
        channel,
        login: { hmacKey: keys[0], issuanceIpKey: keys[1] },
        registration: { hmacKey: keys[2], readVerifiedRange },
        recovery: { hmacKey: keys[3] },
        admission: { hmacKey: keys[4], policies },
        invitation: { hmacKey: keys[5] },
        approval:
          approvalKey && policies.approval
            ? { hmacKey: approvalKey, policies: policies.approval }
            : undefined,
        pushDevices,
        resend,
      },
      tls: { key: tlsKey, cert: tlsCert },
      host,
      port,
      nlu,
    });
    let stopping = false;
    const stop = () => {
      if (stopping) return;
      stopping = true;
      void running
        .close()
        .catch(() => {
          process.stderr.write("Backend shutdown failed.\n");
          process.exitCode = 1;
        })
        .finally(() => keys.forEach((value) => value.fill(0)));
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  } catch (error) {
    await prisma.$disconnect().catch(() => {});
    keys.forEach((value) => value.fill(0));
    throw error;
  } finally {
    tlsKey.fill(0);
  }
}

if (typeof require !== "undefined" && require.main === module)
  void main().catch(() => {
    // Never include configuration, connection strings, keys, or provider errors.
    process.stderr.write("Backend startup failed.\n");
    process.exitCode = 1;
  });
