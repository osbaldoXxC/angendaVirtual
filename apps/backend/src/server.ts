import { createHash, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:https";
import { isIP } from "node:net";
import { isAbsolute } from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { createResendPostgresAdmissionApplication } from "./connected-application.js";
import type { AuthHttpChannel } from "./auth-http-boundary.js";
import type { IdentityAdmissionPolicies } from "./identity-admission.js";
import type { ApprovalAdmissionPolicies } from "./approval-admission.js";
import { createVerifiedPasswordRangeReader } from "./verified-password-ranges.js";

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
    const app = createResendPostgresAdmissionApplication({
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
    });
    const server = createServer(
      { key: tlsKey, cert: tlsCert, minVersion: "TLSv1.2" },
      app,
    );
    await prisma.$connect();
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, () => {
        server.removeListener("error", reject);
        resolve();
      });
    });
    let stopping = false;
    const stop = () => {
      if (stopping) return;
      stopping = true;
      server.close(() => {
        void prisma.$disconnect().finally(() => {
          keys.forEach((value) => value.fill(0));
        });
      });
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

void main().catch(() => {
  // Never include configuration, connection strings, keys, or provider errors.
  process.stderr.write("Backend startup failed.\n");
  process.exitCode = 1;
});
