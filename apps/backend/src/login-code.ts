import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_PATTERN = /^[A-HJ-NP-Z2-9]{8}$/;
const DIGEST_PATTERN = /^[a-f0-9]{64}$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KEY_BYTES = 32;
const DOMAIN = "agenda-virtual:LOGIN:v1";

/** Returns an eight-character LOGIN code using the approved alphabet. */
export function generateLoginCode(): string {
  return Array.from(
    { length: 8 },
    () => ALPHABET[randomInt(ALPHABET.length)],
  ).join("");
}

/** Derives a challenge-bound HMAC digest; the caller must keep the key server-side. */
export function digestLoginCode(
  challengeId: string,
  code: string,
  key: Uint8Array,
): string {
  assertKey(key);
  if (!UUID_PATTERN.test(challengeId) || !CODE_PATTERN.test(code)) {
    throw new TypeError("A valid challenge ID and LOGIN code are required");
  }
  return createHmac("sha256", key)
    .update(`${DOMAIN}\0${challengeId.toLowerCase()}\0${code}`, "utf8")
    .digest("hex");
}

/** Rejects malformed inputs and compares fixed-length HMAC digests in constant time. */
export function verifyLoginCode(
  challengeId: string,
  code: string,
  storedDigest: string,
  key: Uint8Array,
): boolean {
  assertKey(key);
  if (
    !UUID_PATTERN.test(challengeId) ||
    !CODE_PATTERN.test(code) ||
    !DIGEST_PATTERN.test(storedDigest)
  ) {
    return false;
  }
  const expected = Buffer.from(digestLoginCode(challengeId, code, key), "hex");
  const actual = Buffer.from(storedDigest, "hex");
  return timingSafeEqual(expected, actual);
}

function assertKey(key: Uint8Array): void {
  if (key.byteLength < KEY_BYTES) {
    throw new RangeError("LOGIN HMAC key must contain at least 32 bytes");
  }
}
