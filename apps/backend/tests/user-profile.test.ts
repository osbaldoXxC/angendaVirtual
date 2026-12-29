import { expect, it } from "vitest";
import sharp from "sharp";
import { profileChange, profilePhoto } from "../src/user-profile.js";
import { randomUUID } from "node:crypto";
const valid = { username: "Ana_Lopez", version: 0, sessionId: randomUUID() };
it("canonicalizes only valid handles and rejects arbitrary identity fields", () => {
  expect(profileChange.parse(valid).username).toBe("ana_lopez");
  for (const username of [
    "a",
    "2abc",
    "a b",
    "@ana",
    "ana@example.test",
    "аna",
    "a".repeat(25),
  ])
    expect(profileChange.safeParse({ ...valid, username }).success).toBe(false);
  for (const patch of [
    { userId: randomUUID() },
    { version: -1 },
    { photo: "!" },
    { photo: "A".repeat(174768) },
  ])
    expect(profileChange.safeParse({ ...valid, ...patch }).success).toBe(false);
});
it("re-encodes a square WebP without metadata and produces a bounded thumbnail", async () => {
  const sample = sharp({
    create: { width: 512, height: 512, channels: 3, background: "#3a45af" },
  });
  const src = await sample.clone().withMetadata().webp().toBuffer();
  const portrait = await profilePhoto(src.toString("base64"));
  for (const [image, size] of [
    [portrait.photo, 512],
    [portrait.thumbnail, 128],
  ] as const) {
    const data = await sharp(image).metadata();
    expect(data).toMatchObject({ width: size, height: size, format: "webp" });
    expect(data.exif).toBeUndefined();
  }
  for (const bad of [
    Buffer.alloc(16),
    Buffer.alloc(131073),
    src.subarray(0, 25),
    await sample.clone().png().toBuffer(),
    await sample.clone().resize(100, 100).webp().toBuffer(),
  ])
    await expect(profilePhoto(bad.toString("base64"))).rejects.toThrow();
});
