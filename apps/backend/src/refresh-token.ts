import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const DIGEST_PATTERN = /^[a-f0-9]{64}$/;

/** Creates an opaque refresh token with 256 bits of CSPRNG entropy. */
export function generateRefreshToken(): string {
  const bytes = randomBytes(TOKEN_BYTES);
  try {
    return bytes.toString("base64url");
  } finally {
    bytes.fill(0);
  }
}

/** Returns the SHA-256 verifier to persist instead of the refresh token. */
export function digestRefreshToken(token: string): string {
  const bytes = decodeToken(token);
  try {
    return createHash("sha256").update(bytes).digest("hex");
  } finally {
    bytes.fill(0);
  }
}

/** Compares a presented token to its stored verifier without timing leaks. */
export function verifyRefreshToken(
  token: unknown,
  storedDigest: unknown,
): boolean {
  if (typeof token !== "string" || typeof storedDigest !== "string") {
    return false;
  }
  if (!DIGEST_PATTERN.test(storedDigest)) return false;

  let actual: Buffer;
  try {
    actual = Buffer.from(digestRefreshToken(token), "hex");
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

function decodeToken(token: string): Buffer {
  if (!TOKEN_PATTERN.test(token)) {
    throw new TypeError("Refresh token must be canonical base64url");
  }
  const bytes = Buffer.from(token, "base64url");
  if (bytes.length !== TOKEN_BYTES || bytes.toString("base64url") !== token) {
    bytes.fill(0);
    throw new TypeError("Refresh token must be canonical base64url");
  }
  return bytes;
}
