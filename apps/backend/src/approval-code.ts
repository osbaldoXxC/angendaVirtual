import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE = /^[A-HJ-NP-Z2-9]{8}$/;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DIGEST = /^[a-f0-9]{64}$/;

export function generateApprovalCode(): string {
  return Array.from(
    { length: 8 },
    () => ALPHABET[randomInt(ALPHABET.length)],
  ).join("");
}

export function digestApprovalCode(
  challengeId: string,
  code: string,
  key: Uint8Array,
): string {
  if (!(key instanceof Uint8Array) || key.byteLength < 32)
    throw new RangeError("APPROVAL key must contain at least 32 bytes");
  if (!UUID.test(challengeId) || !CODE.test(code))
    throw new TypeError("Invalid APPROVAL challenge or code");
  return createHmac("sha256", key)
    .update(`agenda-virtual:APPROVAL:v1\0${challengeId.toLowerCase()}\0${code}`)
    .digest("hex");
}

export function verifyApprovalCode(
  challengeId: string,
  code: unknown,
  digest: string,
  key: Uint8Array,
): boolean {
  if (!(key instanceof Uint8Array) || key.byteLength < 32)
    throw new RangeError("APPROVAL key must contain at least 32 bytes");
  if (
    !UUID.test(challengeId) ||
    typeof code !== "string" ||
    !CODE.test(code) ||
    !DIGEST.test(digest)
  )
    return false;
  return timingSafeEqual(
    Buffer.from(digestApprovalCode(challengeId, code, key), "hex"),
    Buffer.from(digest, "hex"),
  );
}
