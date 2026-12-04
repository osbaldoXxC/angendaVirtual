import { describe, expect, it } from "vitest";
import {
  digestRefreshToken,
  generateRefreshToken,
  verifyRefreshToken,
} from "../apps/backend/src/refresh-token.js";

describe("opaque refresh token primitive", () => {
  it("generates canonical 256-bit base64url tokens", () => {
    const first = generateRefreshToken();
    const second = generateRefreshToken();

    expect(/^[A-Za-z0-9_-]{43}$/.test(first)).toBe(true);
    expect(first === second).toBe(false);
  });

  it("stores and verifies only a one-way digest", () => {
    const token = generateRefreshToken();
    const digest = digestRefreshToken(token);

    expect(/^[a-f0-9]{64}$/.test(digest)).toBe(true);
    expect(verifyRefreshToken(token, digest)).toBe(true);
    expect(verifyRefreshToken(generateRefreshToken(), digest)).toBe(false);
  });

  it("rejects malformed, noncanonical, and wrong-length tokens", () => {
    const malformed = ["", "x".repeat(43), "A".repeat(44), "A".repeat(42)];
    for (const token of malformed) {
      expect(() => digestRefreshToken(token)).toThrow(TypeError);
      expect(verifyRefreshToken(token, "0".repeat(64))).toBe(false);
    }
    expect(verifyRefreshToken(null, "0".repeat(64))).toBe(false);
    expect(verifyRefreshToken(generateRefreshToken(), "not-a-digest")).toBe(
      false,
    );
  });
});
