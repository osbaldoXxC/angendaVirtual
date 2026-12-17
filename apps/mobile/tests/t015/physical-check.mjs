import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Reference for the dated lab report, not a support threshold.
const bulletin = "2026-12-05";
const validDate = (value) => {
  if (!/^20\d\d-\d\d-\d\d$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return (
    Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value
  );
};

// Do not forward adb output, device IDs, account data or application contents.
export function inspectAndroid(
  run,
  today = new Date().toISOString().slice(0, 10),
) {
  const devices = run(["devices", "-l"])
    .split(/\r?\n/)
    .filter(
      (line) =>
        /^[^\s]+\s+(device|unauthorized|offline|recovery|sideload|bootloader|no permissions)\b/.test(
          line,
        ) && !line.startsWith("List of devices"),
    );
  const pending = {
    physicalSession: "NOT_RUN",
    patchReview: "PENDING",
    bulletin,
  };
  if (devices.length !== 1)
    return { ...pending, status: devices.length ? "SELECT_ONE" : "NO_DEVICE" };
  const [serial, state] = devices[0].trim().split(/\s+/);
  if (state !== "device")
    return {
      ...pending,
      status: state === "unauthorized" ? "AUTHORIZE_USB" : "NOT_READY",
    };
  if (
    serial.startsWith("emulator-") ||
    serial.includes(":") ||
    serial.includes("_adb-tls-")
  )
    return { ...pending, status: "USB_REQUIRED" };
  const get = (key) => run(["-d", "shell", "getprop", key]).trim();
  const api = get("ro.build.version.sdk"),
    patch = get("ro.build.version.security_patch");
  const virtual =
    get("ro.kernel.qemu") === "1" ||
    get("ro.boot.qemu") === "1" ||
    /emulator|ranchu|goldfish|cuttlefish|sdk_gphone|generic/i.test(
      [
        get("ro.hardware"),
        get("ro.product.device"),
        get("ro.build.characteristics"),
      ].join(" "),
    );
  if (virtual) return { ...pending, status: "VIRTUAL" };
  const arm64 = get("ro.product.cpu.abilist").split(",").includes("arm64-v8a");
  const valid = validDate(patch) && patch <= today;
  const apiLevel = /^\d{2}$/.test(api) ? Number(api) : null;
  return {
    ...pending,
    apiLevel,
    arm64,
    patch: valid ? patch : null,
    patchReview: !valid
      ? "CHECK_DATE"
      : patch < bulletin
        ? "OLDER_THAN_REFERENCE"
        : "VERIFY_VENDOR",
    status:
      !apiLevel || apiLevel < 34
        ? "UNSUPPORTED_API"
        : !arm64
          ? "ABI_MISMATCH"
          : "USB_CANDIDATE",
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  const adb = sdk
    ? join(
        sdk,
        "platform-tools",
        process.platform === "win32" ? "adb.exe" : "adb",
      )
    : "adb";
  try {
    const report = inspectAndroid((args) =>
      execFileSync(adb, args, {
        encoding: "utf8",
        timeout: 12000,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      }),
    );
    console.log(JSON.stringify(report));
    if (report.status !== "USB_CANDIDATE") process.exitCode = 2;
  } catch {
    console.error("ADB_UNAVAILABLE_OR_USB_NOT_READY");
    process.exitCode = 1;
  }
}
