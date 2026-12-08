import { createHash, timingSafeEqual } from 'node:crypto';

// Only compares bytes to a digest supplied by a separately trusted source.
// This does not authenticate a manifest or authorize loading an artifact.
export function matchesSha256(bytes, expectedHex) {
  if (!(bytes instanceof Uint8Array) || typeof expectedHex !== 'string' || !/^[0-9a-f]{64}$/i.test(expectedHex)) {
    return false;
  }
  const actual = createHash('sha256').update(bytes).digest();
  return timingSafeEqual(actual, Buffer.from(expectedHex, 'hex'));
}
