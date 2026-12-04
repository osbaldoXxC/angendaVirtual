import { argon2, randomBytes, timingSafeEqual } from "node:crypto";

const MEMORY_KIB = 19 * 1024;
const PASSES = 2;
const PARALLELISM = 1;
const SALT_BYTES = 16;
const TAG_BYTES = 32;
const PHC_PREFIX = "$argon2id$v=19$m=19456,t=2,p=1";
const PHC_PATTERN =
  /^\$argon2id\$v=19\$m=19456,t=2,p=1\$([A-Za-z0-9+/]{22})\$([A-Za-z0-9+/]{43})$/;

function deriveTag(message: Buffer, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2(
      "argon2id",
      {
        message,
        nonce: salt,
        memory: MEMORY_KIB,
        passes: PASSES,
        parallelism: PARALLELISM,
        tagLength: TAG_BYTES,
      },
      (error, tag) => {
        if (error) reject(error);
        else resolve(tag);
      },
    );
  });
}

function encodeBase64(bytes: Buffer): string {
  return bytes.toString("base64").replace(/=+$/, "");
}

function decodeCanonicalBase64(value: string): Buffer | undefined {
  if (!/^[A-Za-z0-9+/]+$/.test(value) || value.length % 4 === 1)
    return undefined;
  const decoded = Buffer.from(value, "base64");
  if (encodeBase64(decoded) === value) return decoded;
  decoded.fill(0);
  return undefined;
}

function isNonEmptyBytes(value: unknown): value is Uint8Array {
  return value instanceof Uint8Array && value.byteLength > 0;
}

/**
 * Low-level KDF only. Callers must bound input and concurrency, apply the
 * approved password policy, and check compromised passwords before hashing.
 * This function neither normalizes nor decides which bytes represent a password.
 */
export async function hashPasswordBytes(
  passwordBytes: Uint8Array,
): Promise<string> {
  if (!isNonEmptyBytes(passwordBytes))
    throw new TypeError("Password material must be a non-empty byte array");

  const message = Buffer.from(passwordBytes);
  const salt = randomBytes(SALT_BYTES);
  let tag: Buffer | undefined;
  try {
    tag = await deriveTag(message, salt);
    return `${PHC_PREFIX}$${encodeBase64(salt)}$${encodeBase64(tag)}`;
  } finally {
    message.fill(0);
    salt.fill(0);
    tag?.fill(0);
  }
}

/** Verify only the current bounded PHC profile; unknown profiles fail closed. */
export async function verifyPasswordBytes(
  passwordBytes: Uint8Array,
  encodedHash: string,
): Promise<boolean> {
  if (!isNonEmptyBytes(passwordBytes) || typeof encodedHash !== "string")
    return false;

  const match = PHC_PATTERN.exec(encodedHash);
  if (!match) return false;

  const salt = decodeCanonicalBase64(match[1]);
  const expected = decodeCanonicalBase64(match[2]);
  if (
    !salt ||
    salt.length !== SALT_BYTES ||
    !expected ||
    expected.length !== TAG_BYTES
  ) {
    salt?.fill(0);
    expected?.fill(0);
    return false;
  }

  const message = Buffer.from(passwordBytes);
  let actual: Buffer | undefined;
  try {
    actual = await deriveTag(message, salt);
    return timingSafeEqual(actual, expected);
  } finally {
    message.fill(0);
    salt.fill(0);
    expected.fill(0);
    actual?.fill(0);
  }
}
