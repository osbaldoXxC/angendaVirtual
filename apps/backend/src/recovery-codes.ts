import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const CODE_BYTES = 24;
const CODE_PATTERN = /^[A-Za-z0-9_-]{32}$/;
const DIGEST_PATTERN = /^[a-f0-9]{64}$/;

/** Generates a printable 192-bit recovery secret. Return it only once. */
export function generateRecoveryCode(): string {
  const bytes = randomBytes(CODE_BYTES);
  try {
    return bytes.toString("base64url");
  } finally {
    bytes.fill(0);
  }
}

/** Returns the SHA-256 verifier for a canonical recovery code. */
export function digestRecoveryCode(code: string): string {
  const bytes = decodeCode(code);
  try {
    return createHash("sha256").update(bytes).digest("hex");
  } finally {
    bytes.fill(0);
  }
}

/** Compares a presented code with its verifier without timing leaks. */
export function verifyRecoveryCode(
  code: unknown,
  storedDigest: unknown,
): boolean {
  if (typeof code !== "string" || typeof storedDigest !== "string")
    return false;
  if (!DIGEST_PATTERN.test(storedDigest)) return false;
  let actual: Buffer;
  try {
    actual = Buffer.from(digestRecoveryCode(code), "hex");
  } catch {
    return false;
  }
  const expected = Buffer.from(storedDigest, "hex");
  try {
    return timingSafeEqual(actual, expected);
  } finally {
    actual.fill(0);
    expected.fill(0);
  }
}

function decodeCode(code: string): Buffer {
  if (!CODE_PATTERN.test(code)) throw new TypeError("Invalid recovery code");
  const bytes = Buffer.from(code, "base64url");
  if (bytes.length !== CODE_BYTES || bytes.toString("base64url") !== code) {
    bytes.fill(0);
    throw new TypeError("Invalid recovery code");
  }
  return bytes;
}
