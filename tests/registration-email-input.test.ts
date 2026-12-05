import { describe, expect, it } from "vitest";
import { parseRegistrationEmail } from "../apps/backend/src/registration-email-input.js";

describe("approved initial registration mailbox profile", () => {
  it("preserves ASCII local part and normalizes only IDNA domain", () => {
    expect(parseRegistrationEmail("Owner.Name+Tag@BÜCHER.Example")).toEqual({
      localPart: "Owner.Name+Tag",
      domainAscii: "xn--bcher-kva.example",
    });
    expect(
      parseRegistrationEmail("!#$%&'*+/=?^_`{|}~-@example.invalid")?.localPart,
    ).toBe("!#$%&'*+/=?^_`{|}~-");
    expect(parseRegistrationEmail("A@example.invalid")).not.toEqual(
      parseRegistrationEmail("a@example.invalid"),
    );
  });
  it.each([
    null,
    1,
    "",
    "a",
    "@example.invalid",
    "a@@example.invalid",
    "a@",
    " a@example.invalid",
    "a@example.invalid ",
    "a\r\n@example.invalid",
    "Name <a@example.invalid>",
    "a(comment)@example.invalid",
    '"a"@example.invalid',
    "á@example.invalid",
    ".a@example.invalid",
    "a..b@example.invalid",
    "a.@example.invalid",
    "a@[127.0.0.1]",
    "a@127.0.0.1",
    "a@[::1]",
    "a@-example.invalid",
    "a@example-.invalid",
    "a@exam_ple.invalid",
    "a@example..invalid",
    "a@example.invalid.",
    "a@example.invalid:25",
    `${"a".repeat(65)}@example.invalid`,
    `a@${"x".repeat(64)}.invalid`,
    "a@\ud800.invalid",
  ])("rejects malformed or excluded mailbox %#", (input) => {
    expect(parseRegistrationEmail(input)).toBeNull();
  });
  it("accepts exact SMTP local and mailbox length boundaries", () => {
    const local = "a".repeat(64);
    const domain = ["b".repeat(63), "c".repeat(63), "d".repeat(61)].join(".");
    expect(`${local}@${domain}`.length).toBe(254);
    expect(parseRegistrationEmail(`${local}@${domain}`)).not.toBeNull();
    expect(parseRegistrationEmail(`${local}@${domain}d`)).toBeNull();
  });
  it.each([
    "example.invalid/evil",
    "example.invalid?x",
    "example.invalid#x",
    "example.invalid\\evil",
    "%65xample.invalid",
  ])("does not parse URL syntax as a mailbox domain", (domain) => {
    expect(parseRegistrationEmail(`owner@${domain}`)).toBeNull();
  });
});
