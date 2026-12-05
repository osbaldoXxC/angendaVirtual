import { describe, expect, it } from "vitest";
import {
  digestRecoveryCode,
  generateRecoveryCode,
  verifyRecoveryCode,
} from "../apps/backend/src/recovery-codes.js";

describe("recovery code primitive", () => {
  it("generates canonical 192-bit secrets and verifies their digest", () => {
    const code = generateRecoveryCode();
    const digest = digestRecoveryCode(code);
    expect(code).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(verifyRecoveryCode(code, digest)).toBe(true);
    expect(verifyRecoveryCode("A".repeat(32), digest)).toBe(false);
  });

  it("rejects malformed encodings and digests", () => {
    expect(() => digestRecoveryCode("invalid")).toThrow(TypeError);
    expect(verifyRecoveryCode("!".repeat(32), "a".repeat(64))).toBe(false);
    expect(verifyRecoveryCode(generateRecoveryCode(), "invalid")).toBe(false);
  });
});
