import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { isPasswordCompromised } from "../apps/backend/src/pwned-passwords.js";

function sha1Parts(bytes: Uint8Array): { prefix: string; suffix: string } {
  const digest = createHash("sha1").update(bytes).digest("hex").toUpperCase();
  return { prefix: digest.slice(0, 5), suffix: digest.slice(5) };
}

describe("local compromised-password lookup", () => {
  it("uses the uppercase SHA-1 prefix and matches a local suffix", async () => {
    const bytes = Buffer.from("synthetic-only-password", "utf8");
    const { prefix, suffix } = sha1Parts(bytes);
    const readRange = vi.fn(async (requestedPrefix: string) => {
      expect(requestedPrefix).toBe(prefix);
      return `AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA:1\n${suffix}:2\n`;
    });

    await expect(isPasswordCompromised(bytes, readRange)).resolves.toBe(true);
    expect(readRange).toHaveBeenCalledOnce();
    bytes.fill(0);
  });

  it("returns clean only after a valid local range has been read", async () => {
    const bytes = Buffer.from("another-synthetic-password", "utf8");
    await expect(
      isPasswordCompromised(bytes, async () => "A".repeat(35) + ":1\n"),
    ).resolves.toBe(false);
    bytes.fill(0);
  });

  it("fails closed when local data is unavailable or malformed", async () => {
    const bytes = Buffer.from("synthetic-only-password", "utf8");
    await expect(
      isPasswordCompromised(bytes, async () => {
        throw new Error("source unavailable");
      }),
    ).rejects.toThrow("Compromised-password data is unavailable");
    await expect(
      isPasswordCompromised(bytes, async () => "not-a-range"),
    ).rejects.toThrow("Compromised-password range is invalid");
    await expect(
      isPasswordCompromised(bytes, async () => `${"A".repeat(35)}:0\n`),
    ).rejects.toThrow("Compromised-password range is invalid");
    await expect(
      isPasswordCompromised(bytes, async () => `${"A".repeat(35)}:1\n\n`),
    ).rejects.toThrow("Compromised-password range is invalid");
    await expect(isPasswordCompromised(bytes, async () => "")).rejects.toThrow(
      "Compromised-password range is invalid",
    );
    await expect(
      isPasswordCompromised(bytes, async () => 42 as unknown as string),
    ).rejects.toThrow("Compromised-password range is invalid");
    bytes.fill(0);
  });

  it("rejects empty and oversized byte strings before reading", async () => {
    const readRange = vi.fn(async () => "A".repeat(35) + ":1\n");
    await expect(
      isPasswordCompromised(Buffer.alloc(0), readRange),
    ).rejects.toThrow(RangeError);
    await expect(
      isPasswordCompromised(Buffer.alloc(4097), readRange),
    ).rejects.toThrow(RangeError);
    expect(readRange).not.toHaveBeenCalled();
  });
});
