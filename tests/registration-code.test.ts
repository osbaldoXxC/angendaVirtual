import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { digestLoginCode } from "../apps/backend/src/login-code.js";
import {
  digestRegistrationCode,
  generateRegistrationCode,
  verifyRegistrationCode,
} from "../apps/backend/src/registration-code.js";

const key = Buffer.alloc(32, 0x5a);

describe("registration verification code", () => {
  it("generates eight characters from the approved registration alphabet", () => {
    expect(generateRegistrationCode()).toMatch(/^[A-Z2-9]{8}$/);
  });

  it("binds the HMAC to its challenge and registration purpose", () => {
    const challengeId = randomUUID();
    const code = "ABC23456";
    const digest = digestRegistrationCode(challengeId, code, key);
    expect(verifyRegistrationCode(challengeId, code, digest, key)).toBe(true);
    expect(verifyRegistrationCode(challengeId, "ABC23457", digest, key)).toBe(
      false,
    );
    expect(verifyRegistrationCode(randomUUID(), code, digest, key)).toBe(false);
    expect(digest).not.toBe(digestLoginCode(challengeId, code, key));
  });

  it("rejects malformed codes and weak keys", () => {
    expect(verifyRegistrationCode(randomUUID(), "IO012345", "x", key)).toBe(
      false,
    );
    expect(() => digestRegistrationCode(randomUUID(), "IO012345", key)).toThrow(
      TypeError,
    );
    expect(() =>
      digestRegistrationCode(randomUUID(), "IO234567", Buffer.alloc(8)),
    ).toThrow(RangeError);
  });
});
