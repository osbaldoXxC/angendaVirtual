import {
  createCipheriv,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";

const uuid = z.uuid().transform((value) => value.toLowerCase());
const token = z
  .string()
  .regex(/^(?:ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]{1,256}\]$/);
const register = z.strictObject({
  requestKey: uuid,
  deviceId: uuid,
  token,
  consent: z.literal(true),
});
const revoke = z.strictObject({ deviceId: uuid });

/** Host must supply distinct, stable secret keys; no environment or key defaults. */
export function createPushDeviceService({
  prisma,
  clock,
  encryptionKey,
  digestKey,
}: {
  prisma: PrismaClient;
  clock: () => Date;
  encryptionKey: Uint8Array;
  digestKey: Uint8Array;
}) {
  if (
    !(encryptionKey instanceof Uint8Array) ||
    encryptionKey.byteLength !== 32 ||
    !(digestKey instanceof Uint8Array) ||
    digestKey.byteLength < 32 ||
    (digestKey.byteLength === 32 &&
      timingSafeEqual(Buffer.from(encryptionKey), Buffer.from(digestKey)))
  )
    throw new TypeError("Push key configuration unavailable");
  const key = Buffer.from(encryptionKey),
    searchKey = Buffer.from(digestKey);
  const mac = (parts: readonly string[]) =>
    createHmac("sha256", searchKey)
      .update(JSON.stringify(["push-device-v1", ...parts]))
      .digest("hex");
  return {
    async register(accessToken: unknown, body: unknown) {
      const parsed = register.safeParse(body);
      if (!parsed.success) return { status: "invalid" as const };
      const input = parsed.data;
      return prisma.$transaction(async (tx) => {
        const actor = await authenticateAccessToken(tx, accessToken, clock);
        if (!actor) return { status: "unauthorized" as const };
        if (!(await holdRpoWriteAuthority(tx)))
          return { status: "unavailable" as const };
        const digest = mac(["token", input.token]);
        const payload = mac([
          "register",
          actor.userId,
          actor.sessionId,
          input.deviceId,
          digest,
        ]);
        const [prior] = await tx.$queryRaw<
          Array<{ payload_digest: string; revoked_at: Date | null }>
        >`
          SELECT r.payload_digest, d.revoked_at FROM push_device_receipts r JOIN push_devices d ON d.id = r.push_device_id
          WHERE r.user_id = ${actor.userId}::uuid AND r.session_id = ${actor.sessionId}::uuid AND r.request_key = ${input.requestKey}::uuid
        `;
        const current = await authenticateAccessToken(tx, accessToken, clock);
        if (!current || current.sessionId !== actor.sessionId)
          return { status: "unauthorized" as const };
        if (prior)
          return prior.payload_digest !== payload
            ? { status: "idempotency-conflict" as const }
            : prior.revoked_at
              ? { status: "state-conflict" as const }
              : { status: "replayed" as const };
        const [existing] = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM push_devices WHERE revoked_at IS NULL AND (token_digest = ${digest} OR (session_id = ${actor.sessionId}::uuid AND device_id = ${input.deviceId}::uuid)) FOR UPDATE
        `;
        if (existing) return { status: "state-conflict" as const };
        const nonce = randomBytes(12),
          cipher = createCipheriv("aes-256-gcm", key, nonce);
        cipher.setAAD(
          Buffer.from(
            JSON.stringify([
              "push-device-v1",
              actor.userId,
              actor.sessionId,
              input.deviceId,
            ]),
            "utf8",
          ),
        );
        const plaintext = Buffer.from(input.token, "utf8");
        let ciphertext: Buffer;
        try {
          ciphertext = Buffer.concat([
            cipher.update(plaintext),
            cipher.final(),
          ]);
        } finally {
          plaintext.fill(0);
        }
        const tag = cipher.getAuthTag(),
          id = randomUUID(),
          now = clock();
        await tx.$executeRaw`INSERT INTO push_devices (id, user_id, session_id, device_id, token_digest, token_ciphertext, token_nonce, token_tag, consented_at)
          VALUES (${id}::uuid, ${actor.userId}::uuid, ${actor.sessionId}::uuid, ${input.deviceId}::uuid, ${digest}, ${ciphertext}, ${nonce}, ${tag}, ${now})`;
        await tx.$executeRaw`INSERT INTO push_device_receipts (user_id, session_id, request_key, payload_digest, push_device_id)
          VALUES (${actor.userId}::uuid, ${actor.sessionId}::uuid, ${input.requestKey}::uuid, ${payload}, ${id}::uuid)`;
        await tx.$executeRaw`INSERT INTO push_device_audit (id, push_device_id, actor_id, operation, occurred_at)
          VALUES (${randomUUID()}::uuid, ${id}::uuid, ${actor.userId}::uuid, 'REGISTER', ${now})`;
        return { status: "registered" as const };
      });
    },
    async revoke(accessToken: unknown, body: unknown) {
      const parsed = revoke.safeParse(body);
      if (!parsed.success) return { status: "invalid" as const };
      return prisma.$transaction(async (tx) => {
        const actor = await authenticateAccessToken(tx, accessToken, clock);
        if (!actor) return { status: "unauthorized" as const };
        const rows = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM push_devices WHERE user_id = ${actor.userId}::uuid AND session_id = ${actor.sessionId}::uuid
            AND device_id = ${parsed.data.deviceId}::uuid AND revoked_at IS NULL FOR UPDATE
        `;
        const current = await authenticateAccessToken(tx, accessToken, clock);
        if (!current || current.sessionId !== actor.sessionId)
          return { status: "unauthorized" as const };
        const now = clock();
        for (const row of rows) {
          await tx.$executeRaw`UPDATE push_devices SET revoked_at = ${now}, token_digest = NULL, token_ciphertext = NULL, token_nonce = NULL, token_tag = NULL WHERE id = ${row.id}::uuid`;
          await tx.$executeRaw`INSERT INTO push_device_audit (id, push_device_id, actor_id, operation, occurred_at) VALUES (${randomUUID()}::uuid, ${row.id}::uuid, ${actor.userId}::uuid, 'REVOKE', ${now})`;
        }
        return { status: "revoked" as const };
      });
    },
  };
}
