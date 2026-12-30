import { it, expect, vi } from "vitest";
import {
  createAndroidNativePurgeProvider,
  createPurgeCandidate,
  getAndroidOfflineDatabaseDirectory,
  registerAndroidOfflineScope,
} from "../src/offline/purge-candidate";
import {
  provisionOfflineKey,
  readOfflineKey,
} from "../src/offline/secure-key-store";
import traces from "../../../docs/operacion/evidencias/I02/T-030c/purge.json";
const mocks = vi.hoisted(() => ({
  platform: { OS: "android" },
  module: vi.fn(),
  get: vi.fn(),
  set: vi.fn(),
  remove: vi.fn(),
  random: vi.fn(),
}));
vi.mock("expo", () => ({ requireOptionalNativeModule: mocks.module }));
vi.mock("react-native", () => ({ Platform: mocks.platform }));
vi.mock("expo-crypto", () => ({ getRandomBytesAsync: mocks.random }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: mocks.get,
  setItemAsync: mocks.set,
  deleteItemAsync: mocks.remove,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 3,
}));
const handle = "a".repeat(32),
  directory = "/sandbox/synthetic",
  scopeVersion = "android-no-backup-v1";
const report = {
  handle,
  scopeVersion,
  durable: true,
  standardBackupExclusion: "confirmed",
  database: "absent",
  wal: "absent",
  shm: "absent",
  journal: "absent",
  backups: "unconfirmed",
};
const errors = [
  "key",
  "clock",
  "close",
  "missing",
  "handle",
  "scopeVersion",
  "durable",
  "standardBackupExclusion",
  "database",
  "wal",
  "shm",
  "journal",
  "backups",
  "type",
  "clear",
];
const variants: Record<string, string[]> = {
  Invalid: [
    "handle",
    "platform",
    "module",
    "registerOfflineScope",
    "databaseDirectory",
    "removeAndConfirm",
    "scope",
    "directory",
  ],
  Failed: ["existing", "random", "invalid", "malformed"],
  Clean: errors,
};
for (const [key, steps] of Object.entries(traces))
  for (const variant of variants[key] ?? ["normal"])
    it(key + " " + variant, async () => {
      mocks.platform.OS = variant === "platform" ? "ios" : "android";
      const native = {
        databaseDirectory: vi
          .fn()
          .mockResolvedValue(variant === "directory" ? "relative" : directory),
        registerOfflineScope: vi
          .fn()
          .mockResolvedValue(variant === "scope" ? "unknown" : scopeVersion),
        removeAndConfirm: vi.fn().mockResolvedValue(report),
      };
      mocks.module.mockReturnValue(
        variant === "module"
          ? null
          : variant in native
            ? { ...native, [variant]: null }
            : native,
      );
      let stored: string | null = null,
        marked = false;
      const bytes = new Uint8Array(32).fill(15);
      mocks.random.mockResolvedValue(bytes);
      mocks.get.mockImplementation(async () => stored);
      mocks.set.mockImplementation(async (_: string, value: string) => {
        stored = value;
      });
      mocks.remove.mockImplementation(async () => {
        stored = null;
      });
      const ledger = {
        isMarked: vi.fn(async () => marked),
        mark: vi.fn(async () => {
          marked = true;
        }),
        clear: vi.fn(async () => {
          marked = false;
        }),
      };
      const closeStore = vi.fn(),
        deleteClockAnchor = vi.fn().mockResolvedValue(true);
      let api!: ReturnType<typeof createPurgeCandidate>,
        pending!: Promise<"complete" | "pending" | "no-pending-intent">;
      const start = Promise.withResolvers<void>(),
        release = Promise.withResolvers<void>();
      for (const [action] of steps) {
        switch (action) {
          case "invalid":
            await expect(
              registerAndroidOfflineScope(
                variant === "handle" ? "bad" : handle,
              ),
            ).rejects.toThrow();
            expect(native.removeAndConfirm).not.toHaveBeenCalled();
            break;
          case "register":
            expect(await registerAndroidOfflineScope(handle)).toBe(directory);
            expect(await getAndroidOfflineDatabaseDirectory(handle)).toBe(
              directory,
            );
            api = createPurgeCandidate({
              handle,
              ledger,
              closeStore,
              deleteClockAnchor,
              native: createAndroidNativePurgeProvider(),
            });
            break;
          case "bad":
            if (variant === "existing") stored = "b".repeat(64);
            if (variant === "random")
              mocks.random.mockResolvedValueOnce(new Uint8Array(31));
            if (variant === "malformed") {
              stored = "bad";
              await expect(readOfflineKey(handle)).rejects.toThrow(
                "Vault key unavailable",
              );
            } else
              await expect(
                provisionOfflineKey(variant === "invalid" ? "bad" : handle),
              ).rejects.toThrow();
            expect(mocks.set).not.toHaveBeenCalled();
            break;
          case "provision":
            await provisionOfflineKey(handle);
            expect(await readOfflineKey(handle)).toBe("0f".repeat(32));
            expect(bytes.every((b) => b === 0)).toBe(true);
            break;
          case "resume":
            expect(await api.resume()).toBe("no-pending-intent");
            expect(await api.isPending()).toBe(false);
            expect(mocks.remove).not.toHaveBeenCalled();
            break;
          case "purge":
            closeStore.mockImplementationOnce(async () => {
              start.resolve();
              await release.promise;
              if (variant === "close") throw Error("busy");
            });
            pending = api.start();
            await start.promise;
            expect(marked).toBe(true);
            expect(mocks.remove).not.toHaveBeenCalled();
            break;
          case "blocked":
            if (variant === "clock")
              deleteClockAnchor.mockResolvedValueOnce(false);
            else if (variant === "key")
              mocks.remove.mockResolvedValueOnce(undefined);
            else if (variant === "clear")
              ledger.clear.mockResolvedValueOnce(undefined);
            else if (variant !== "close")
              native.removeAndConfirm.mockResolvedValueOnce(
                variant === "missing"
                  ? null
                  : variant === "type"
                    ? { ...report, durable: "true" }
                    : {
                        ...report,
                        [variant]:
                          variant === "handle"
                            ? "different"
                            : variant === "durable"
                              ? false
                              : variant === "backups"
                                ? "confirmed"
                                : "unconfirmed",
                      },
              );
            release.resolve();
            expect(await pending).toBe("pending");
            expect(await api.isPending()).toBe(true);
            break;
          case "confirm":
          case "retry":
            if (action === "confirm") release.resolve();
            expect(await (action === "confirm" ? pending : api.resume())).toBe(
              "complete",
            );
            expect(await api.isPending()).toBe(false);
            expect(await readOfflineKey(handle)).toBeNull();
            expect(native.removeAndConfirm).toHaveBeenCalledWith(handle);
            expect(ledger.clear).toHaveBeenCalledWith(handle);
            break;
          default:
            throw Error(action);
        }
      }
    });
