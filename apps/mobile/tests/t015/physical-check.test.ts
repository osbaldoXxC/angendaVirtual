import { test, expect } from "vitest";
import { inspectAndroid } from "./physical-check.mjs";
const today = "2026-12-17";
function probe(
  overrides: Record<string, string> = {},
  listing = "SYNTHETIC_ID device usb:1-2",
) {
  const props: Record<string, string> = {
    "ro.build.version.sdk": "34",
    "ro.build.version.security_patch": "2026-12-05",
    "ro.product.cpu.abilist": "arm64-v8a,armeabi-v7a",
    ...overrides,
  };
  return inspectAndroid((args: string[]) => {
    if (args[0] === "devices")
      return "List of devices attached\n" + listing + "\n";
    expect(args.slice(0, 3)).toEqual(["-d", "shell", "getprop"]);
    return props[args[3]] ?? "";
  }, today);
}
test("una conexión no acredita AP696 ni AP765 y no expone identificadores", () => {
  const report = probe();
  expect(report).toMatchObject({
    status: "USB_CANDIDATE",
    physicalSession: "NOT_RUN",
    patchReview: "VERIFY_VENDOR",
    apiLevel: 34,
  });
  expect(JSON.stringify(report)).not.toContain("SYNTHETIC_ID");
});
test.each([
  ["", "NO_DEVICE"],
  ["a unauthorized", "AUTHORIZE_USB"],
  ["a offline", "NOT_READY"],
  ["a device\nb unauthorized", "SELECT_ONE"],
  ["emulator-5554 device", "USB_REQUIRED"],
  ["192.0.2.10:5555 device", "USB_REQUIRED"],
])("selección de transporte %s", (devices, status) =>
  expect(probe({}, devices).status).toBe(status),
);
test("rechaza emulador, API anterior y arquitectura incompatible", () => {
  expect(probe({ "ro.kernel.qemu": "1" }).status).toBe("VIRTUAL");
  expect(probe({ "ro.hardware": "ranchu" }).status).toBe("VIRTUAL");
  expect(probe({ "ro.build.version.sdk": "33" }).status).toBe(
    "UNSUPPORTED_API",
  );
  expect(probe({ "ro.product.cpu.abilist": "x86_64" }).status).toBe(
    "ABI_MISMATCH",
  );
});
test("API 29 con solo ARM de 32 bits no admite el APK de producto", () => {
  expect(
    probe({
      "ro.build.version.sdk": "29",
      "ro.product.cpu.abilist": "armeabi-v7a,armeabi",
      "ro.build.version.security_patch": "2020-01-01",
    }),
  ).toMatchObject({
    status: "UNSUPPORTED_API",
    arm64: false,
    patchReview: "OLDER_THAN_REFERENCE",
    physicalSession: "NOT_RUN",
  });
});
test("un parche viejo, futuro, malformado o ausente requiere revisión", () => {
  const field = "ro.build.version.security_patch";
  expect(probe({ [field]: "2023-09-05" }).patchReview).toBe(
    "OLDER_THAN_REFERENCE",
  );
  for (const date of ["2026-02-30", "2027-01-01", "redacted", ""])
    expect(probe({ [field]: date })).toMatchObject({
      patch: null,
      patchReview: "CHECK_DATE",
    });
});
