import { domainToASCII } from "node:url";

export type NormalizedEmailIdentity = {
  localPart: string;
  domainAscii: string;
};

/** Normalizes only the IDNA domain; callers own mailbox parsing and validation. */
export function normalizeEmailIdentity(
  localPart: string,
  domain: string,
): NormalizedEmailIdentity | null {
  if (localPart.length === 0 || domain.length === 0) return null;
  const domainAscii = domainToASCII(domain).toLowerCase();
  if (domainAscii.length === 0) return null;
  return { localPart, domainAscii };
}
