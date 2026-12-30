import { describe, expect, it } from "vitest";
import {
  hashPasswordBytes,
  verifyPasswordBytes,
} from "../apps/backend/src/password-hash.js";

const candidate = Buffer.from("fictional password phrase", "utf8");

describe("bounded Argon2id PHC profile", () => {
  it("creates and verifies the supported versioned profile", async () => {
    const encoded = await hashPasswordBytes(candidate);

    expect(encoded).toMatch(
      /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/,
    );
    expect(await verifyPasswordBytes(candidate, encoded)).toBe(true);
    expect(
      await verifyPasswordBytes(
        Buffer.from("different fictional phrase"),
        encoded,
      ),
    ).toBe(false);
  });

  it("generates a fresh salt for the same input", async () => {
    const first = await hashPasswordBytes(candidate);
    const second = await hashPasswordBytes(candidate);

    expect(first).not.toBe(second);
  });

  it("rejects malformed, noncanonical, and unsupported stored profiles", async () => {
    const invalidProfiles = [
      "",
      "$argon2id$v=16$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      "$argon2id$v=19$m=999999999,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      "$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      "$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
    ];

    for (const profile of invalidProfiles)
      expect(await verifyPasswordBytes(candidate, profile)).toBe(false);

    const parts = (await hashPasswordBytes(candidate)).split("$");
    for (const segment of [4, 5]) {
      const noncanonical = [...parts];
      const value = noncanonical[segment];
      if (!value) throw new Error("Expected encoded PHC segment");
      noncanonical[segment] = `${value.slice(0, -1)}B`;
      expect(
        await verifyPasswordBytes(
          candidate,
          `$${noncanonical.slice(1).join("$")}`,
        ),
      ).toBe(false);
    }

    expect(await verifyPasswordBytes(Buffer.alloc(0), invalidProfiles[1])).toBe(
      false,
    );
    expect(await verifyPasswordBytes(candidate, 42 as unknown as string)).toBe(
      false,
    );
  });

  it("rejects empty input before deriving a hash", async () => {
    await expect(hashPasswordBytes(Buffer.alloc(0))).rejects.toThrow(TypeError);
  });
});
