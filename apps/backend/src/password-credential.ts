import { hashPasswordBytes } from "./password-hash.js";
import {
  isPasswordCompromised,
  type VerifiedSha1RangeReader,
} from "./pwned-passwords.js";
import { preparePasswordInput } from "./password-input.js";

export class PasswordCompromisedError extends Error {}

/** Prepare, check, and hash one password without retaining its input bytes. */
export async function createPasswordCredential(
  input: unknown,
  readVerifiedRange: VerifiedSha1RangeReader,
): Promise<string> {
  const passwordBytes = preparePasswordInput(input);
  try {
    if (await isPasswordCompromised(passwordBytes, readVerifiedRange)) {
      throw new PasswordCompromisedError("Password is compromised");
    }
    return await hashPasswordBytes(passwordBytes);
  } finally {
    passwordBytes.fill(0);
  }
}
