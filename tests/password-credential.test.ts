import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createPasswordCredential } from "../apps/backend/src/password-credential.js";

function sha1Parts(value: string): { prefix: string; suffix: string } {
  const digest = createHash("sha1")
    .update(value.normalize("NFC"), "utf8")
    .digest("hex")
    .toUpperCase();
  return { prefix: digest.slice(0, 5), suffix: digest.slice(5) };
}

describe("password credential preparation", () => {
  it("checks normalized bytes locally before creating a PHC hash", async () => {
    const password = "fictional phrase with spaces";
    const { prefix } = sha1Parts(password);
    const readRange = vi.fn(async (requestedPrefix: string) => {
      expect(requestedPrefix).toBe(prefix);
      return `${"A".repeat(35)}:1\n`;
    });

    const credential = await createPasswordCredential(password, readRange);

    expect(credential).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(readRange).toHaveBeenCalledOnce();
  });

  it("fails closed for compromised passwords and unavailable data", async () => {
    const password = "fictional compromised phrase";
    const { suffix } = sha1Parts(password);
    await expect(
      createPasswordCredential(password, async () => `${suffix}:1\n`),
    ).rejects.toThrow("Password is compromised");
    await expect(
      createPasswordCredential(password, async () => {
        throw new Error("unavailable");
      }),
    ).rejects.toThrow("Compromised-password data is unavailable");
  });

  it("rejects invalid password policy before querying the local range", async () => {
    const readRange = vi.fn(async () => `${"A".repeat(35)}:1\n`);
    await expect(
      createPasswordCredential("too short", readRange),
    ).rejects.toThrow(RangeError);
    expect(readRange).not.toHaveBeenCalled();
  });
});
