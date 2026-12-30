import { createHash } from "node:crypto";

const MAX_PASSWORD_BYTES = 4096;
const RANGE_LINE = /^([A-F0-9]{35}):([1-9][0-9]*)$/;

/** Reads a range from an approved, integrity-checked local snapshot only. */
export type VerifiedSha1RangeReader = (prefix: string) => Promise<string>;

/**
 * Checks prepared UTF-8 password bytes against a local HIBP SHA-1 range.
 * The reader must never access the network and must fail unless its local
 * snapshot was verified against the project's approved integrity manifest.
 */
export async function isPasswordCompromised(
  passwordBytes: Uint8Array,
  readVerifiedRange: VerifiedSha1RangeReader,
): Promise<boolean> {
  if (
    !(passwordBytes instanceof Uint8Array) ||
    passwordBytes.byteLength === 0 ||
    passwordBytes.byteLength > MAX_PASSWORD_BYTES
  ) {
    throw new RangeError("Password bytes are outside the supported range");
  }

  const digest = createHash("sha1").update(passwordBytes).digest();
  const hexadecimalDigest = digest.toString("hex").toUpperCase();
  const prefix = hexadecimalDigest.slice(0, 5);
  const suffix = hexadecimalDigest.slice(5);

  try {
    let range: string;
    try {
      range = await readVerifiedRange(prefix);
    } catch {
      throw new Error("Compromised-password data is unavailable");
    }
    return findSuffix(range, suffix);
  } finally {
    digest.fill(0);
  }
}

function findSuffix(range: string, expected: string): boolean {
  if (typeof range !== "string" || range.length === 0) {
    throw new TypeError("Compromised-password range is invalid");
  }

  let found = false;
  const lines = range.split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    if (line.length === 0 && index === lines.length - 1) continue;
    const match = RANGE_LINE.exec(line);
    if (match === null) {
      throw new TypeError("Compromised-password range is invalid");
    }
    if (match[1] === expected) found = true;
  }
  return found;
}
