import { createHash, randomBytes } from "node:crypto";

const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Generates a 256-bit opaque token for transient client delivery. */
export function generateOpaqueToken(): string {
  const bytes = randomBytes(TOKEN_BYTES);
  try {
    return bytes.toString("base64url");
  } finally {
    bytes.fill(0);
  }
}

/** Returns the persisted verifier for a canonical opaque token. */
export function digestOpaqueToken(token: string): string {
  if (!TOKEN_PATTERN.test(token)) {
    throw new TypeError("Token must be canonical base64url");
  }
  const bytes = Buffer.from(token, "base64url");
  try {
    if (bytes.length !== TOKEN_BYTES || bytes.toString("base64url") !== token) {
      throw new TypeError("Token must be canonical base64url");
    }
    return createHash("sha256").update(bytes).digest("hex");
  } finally {
    bytes.fill(0);
  }
}
