import { isIP } from "node:net";
import {
  normalizeEmailIdentity,
  type NormalizedEmailIdentity,
} from "./email-identity.js";

const ATOM = /^[A-Za-z0-9!#$%&'*+\/=?^_\x60{|}~-]+$/;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Approved initial mailbox profile: ASCII dot-atom local, IDNA domain.
 * Preserve the local part byte for byte; reject rather than trim or coerce. */
export function parseRegistrationEmail(
  input: unknown,
): NormalizedEmailIdentity | null {
  if (
    typeof input !== "string" ||
    input.trim() !== input ||
    /[\u0000-\u0020\u007f]/.test(input)
  )
    return null;
  const separator = input.indexOf("@");
  if (separator < 1 || separator !== input.lastIndexOf("@")) return null;
  const local = input.slice(0, separator),
    domain = input.slice(separator + 1);
  // domainToASCII uses URL host parsing and can discard URL suffixes or decode %.
  if (/[\/\\?#:%@\[\]]/.test(domain)) return null;
  if (local.length > 64 || !local.split(".").every((atom) => ATOM.test(atom)))
    return null;
  try {
    const identity = normalizeEmailIdentity(local, domain);
    if (
      !identity ||
      identity.domainAscii.length > 253 ||
      isIP(identity.domainAscii) ||
      local.length + identity.domainAscii.length + 1 > 254 ||
      !identity.domainAscii.split(".").every((label) => LABEL.test(label))
    )
      return null;
    return identity;
  } catch {
    return null;
  }
}
