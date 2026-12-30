import { createHash, timingSafeEqual } from "node:crypto";
import { open } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import type { VerifiedSha1RangeReader } from "./pwned-passwords.js";

/** An approved manifest is supplied by the operator, not downloaded here.
 * Each key is a five-character SHA-1 prefix and each value is the expected
 * SHA-256 of the complete local range file. A missing entry fails closed. */
export function createVerifiedPasswordRangeReader(config: {
  directory: string;
  approvedDigests: ReadonlyMap<string, string>;
  maxRangeBytes: number;
}): VerifiedSha1RangeReader {
  if (
    !isAbsolute(config.directory) ||
    !Number.isSafeInteger(config.maxRangeBytes) ||
    config.maxRangeBytes < 1
  )
    throw new TypeError("Password range configuration unavailable");
  // Copy the trusted mapping so mutation of the caller's map cannot silently
  // change the integrity decision made by an already-created reader.
  const digests = new Map(config.approvedDigests);
  return async (prefix) => {
    if (!/^[A-F0-9]{5}$/.test(prefix))
      throw new TypeError("Invalid range prefix");
    const expectedHex = digests.get(prefix);
    if (!expectedHex || !/^[a-f0-9]{64}$/.test(expectedHex))
      throw new Error("Password range unavailable");
    const handle = await open(join(config.directory, `${prefix}.txt`), "r");
    let bytes: Buffer | null = null;
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size < 1 || stat.size > config.maxRangeBytes)
        throw new Error("Password range unavailable");
      bytes = Buffer.alloc(stat.size);
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesRead } = await handle.read(
          bytes,
          offset,
          bytes.length - offset,
          offset,
        );
        if (!bytesRead) throw new Error("Password range unavailable");
        offset += bytesRead;
      }
      // An appended byte after stat is not part of the approved file.
      const extra = Buffer.alloc(1);
      try {
        if ((await handle.read(extra, 0, 1, offset)).bytesRead)
          throw new Error("Password range unavailable");
      } finally {
        extra.fill(0);
      }
      const actual = createHash("sha256").update(bytes).digest();
      const expected = Buffer.from(expectedHex, "hex");
      try {
        if (!timingSafeEqual(actual, expected))
          throw new Error("Password range unavailable");
      } finally {
        actual.fill(0);
        expected.fill(0);
      }
      return bytes.toString("utf8");
    } finally {
      bytes?.fill(0);
      await handle.close();
    }
  };
}
