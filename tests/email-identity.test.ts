import { describe, expect, it } from "vitest";
import { normalizeEmailIdentity } from "../apps/backend/src/email-identity.js";

describe("email identity normalization", () => {
  it("preserves the local-part exactly and normalizes only the domain", () => {
    const localPart = "User.Name+tage\u0301";
    expect(normalizeEmailIdentity(localPart, "MÜNICH.example")).toEqual({
      localPart,
      domainAscii: "xn--mnich-kva.example",
    });
  });

  it("does not normalize the local-part to Unicode NFC", () => {
    const decomposed = normalizeEmailIdentity("e\u0301", "example.com");
    const composed = normalizeEmailIdentity("é", "example.com");
    expect(decomposed?.localPart).toBe("e\u0301");
    expect(composed?.localPart).toBe("é");
    expect(decomposed?.localPart).not.toBe(composed?.localPart);
  });

  it.each([
    ["", "example.com"],
    ["owner", ""],
    ["owner", "not a valid domain"],
  ])("rejects an empty or invalid identity component", (localPart, domain) => {
    expect(normalizeEmailIdentity(localPart, domain)).toBeNull();
  });
});
