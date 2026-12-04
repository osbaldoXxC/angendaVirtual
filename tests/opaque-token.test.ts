import { describe, expect, it } from "vitest";
import {
  digestOpaqueToken,
  generateOpaqueToken,
} from "../apps/backend/src/opaque-token.js";

describe("opaque access token primitive", () => {
  it("generates canonical tokens and stores only a one-way digest", () => {
    const token = generateOpaqueToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const digest = digestOpaqueToken(token);
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(digest).not.toBe(token);
  });

  it("rejects malformed and non-canonical base64url tokens", () => {
    expect(() => digestOpaqueToken("invalid")).toThrow(TypeError);
    expect(() => digestOpaqueToken(`${"A".repeat(42)}B`)).toThrow(TypeError);
  });
});
