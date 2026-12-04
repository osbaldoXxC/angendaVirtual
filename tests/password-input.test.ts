import { describe, expect, it } from "vitest";
import { preparePasswordInput } from "../apps/backend/src/password-input.js";

describe("password input policy", () => {
  it("accepts the approved minimum and preserves whitespace exactly", () => {
    const bytes = preparePasswordInput("  phrase 123");
    expect(bytes.toString("utf8")).toBe("  phrase 123");
    bytes.fill(0);
  });

  it("rejects values below the minimum and above the maximum", () => {
    expect(() => preparePasswordInput("a".repeat(11))).toThrow(RangeError);
    expect(() => preparePasswordInput("a".repeat(1025))).toThrow(RangeError);
  });

  it("counts Unicode code points and accepts all scalar values", () => {
    const bytes = preparePasswordInput("😀".repeat(12));
    expect(bytes.byteLength).toBe(48);
    bytes.fill(0);
  });

  it("normalizes to NFC before encoding", () => {
    const decomposed = preparePasswordInput("e\u0301".repeat(12));
    const composed = preparePasswordInput("é".repeat(12));
    expect(decomposed.equals(composed)).toBe(true);
    decomposed.fill(0);
    composed.fill(0);
  });

  it("accepts a maximum-length decomposed equivalent and bounds normalization work", () => {
    const decomposed = preparePasswordInput("e\u0301".repeat(1024));
    expect(decomposed.byteLength).toBe(2048);
    decomposed.fill(0);
    expect(() => preparePasswordInput("a".repeat(4097))).toThrow(RangeError);
  });

  it("rejects non-strings and ill-formed surrogate sequences", () => {
    expect(() => preparePasswordInput(null)).toThrow(TypeError);
    expect(() => preparePasswordInput("x".repeat(11) + "\ud800")).toThrow(
      TypeError,
    );
    expect(() => preparePasswordInput("x".repeat(11) + "\udc00")).toThrow(
      TypeError,
    );
  });
});
