import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  digestLoginCode,
  generateLoginCode,
  verifyLoginCode,
} from "../apps/backend/src/login-code.js";

const key = Buffer.alloc(32, 0x5a);
const challenge = randomUUID();
const code = "ABC23456";

describe("LOGIN code primitive", () => {
  it("generates codes with the approved eight-character alphabet", () => {
    for (let i = 0; i < 100; i += 1) {
      expect(generateLoginCode()).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    }
  });

  it("binds an HMAC digest to the LOGIN purpose and challenge", () => {
    const digest = digestLoginCode(challenge, code, key);
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(verifyLoginCode(challenge, code, digest, key)).toBe(true);
    expect(verifyLoginCode(challenge, "ABC23457", digest, key)).toBe(false);
    expect(verifyLoginCode(randomUUID(), code, digest, key)).toBe(false);
    expect(verifyLoginCode(challenge, code, digest, Buffer.alloc(32, 1))).toBe(
      false,
    );
  });

  it("rejects malformed codes, digests, IDs, and weak keys", () => {
    const digest = digestLoginCode(challenge, code, key);
    expect(verifyLoginCode(challenge, "abc23456", digest, key)).toBe(false);
    expect(verifyLoginCode(challenge, "ABC01256", digest, key)).toBe(false);
    expect(verifyLoginCode(challenge, "ABC2345", digest, key)).toBe(false);
    expect(verifyLoginCode("not-a-uuid", code, digest, key)).toBe(false);
    expect(verifyLoginCode(challenge, code, "bad-digest", key)).toBe(false);
    expect(() => digestLoginCode(challenge, code, Buffer.alloc(31))).toThrow(
      RangeError,
    );
  });
});
