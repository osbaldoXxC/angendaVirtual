import { expect, it, vi } from "vitest";
import { createAndroidPersistentClockCandidate } from "../src/offline/android-persistent-clock-candidate";
import traces from "../../../docs/operacion/evidencias/I02/T-030c/anchor.json";
const m = vi.hoisted(() => ({
  sample: vi.fn(),
  get: vi.fn(),
  set: vi.fn(),
  remove: vi.fn(),
  subscribe: vi.fn(),
}));
vi.mock("expo", () => ({
  requireOptionalNativeModule: () => ({ sample: m.sample }),
}));
vi.mock("react-native", () => ({
  Platform: { OS: "android" },
  AppState: { currentState: "active", addEventListener: m.subscribe },
}));
vi.mock("expo-secure-store", () => ({
  getItemAsync: m.get,
  setItemAsync: m.set,
  deleteItemAsync: m.remove,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 3,
}));
const actorId = "11111111-1111-4111-8111-111111111111",
  sessionId = "22222222-2222-4222-8222-222222222222",
  handle = "a".repeat(32);
const scope = {
  origin: "https://example.test",
  actorId,
  ownerId: actorId,
  sessionId,
};
const before = {
  processToken: actorId,
  elapsedMs: 10,
  bootCount: 1,
  source: "android.elapsedRealtime.bootCount",
};
const variants: Record<string, string[]> = {
  Denied: ["handle", "throw", "sample", "boot", "scope", "readback", "write"],
  Failed: ["missing", "shape", "broken", "boot", "scope", "null"],
  Lost: ["bad", "time", "process", "boot"],
  Removed: ["ok", "failure"],
};
for (const [key, steps] of Object.entries(traces))
  for (const v of variants[key])
    it(key + " " + v, async () => {
      let stored: string | null = null,
        notify!: (s: string) => void;
      m.subscribe.mockImplementation((_, fn) => {
        notify = fn;
        return { remove: vi.fn() };
      });
      m.get.mockImplementation(async () => stored);
      m.set.mockImplementation(async (_: string, body: string) => {
        stored = body;
      });
      m.remove.mockImplementation(async () => {
        stored = null;
      });
      m.sample.mockReset().mockResolvedValue(before);
      const mayAccessScope = vi.fn().mockResolvedValue(true);
      const api = createAndroidPersistentClockCandidate({
        scope,
        handle: v === "handle" ? "bad" : handle,
        mayAccessScope,
      });
      for (const [action] of steps) {
        switch (action) {
          case "reject":
            if (v === "throw")
              mayAccessScope.mockRejectedValueOnce(Error("denied"));
            if (v === "sample") m.sample.mockRejectedValueOnce(Error("native"));
            if (v === "boot")
              m.sample
                .mockResolvedValueOnce(before)
                .mockResolvedValueOnce({ ...before, bootCount: 2 });
            if (v === "readback") m.get.mockResolvedValueOnce(null);
            if (v === "write") m.set.mockRejectedValueOnce(Error("disk"));
            expect(
              await api.validateOnline(async () =>
                v === "scope" ? { ...scope, sessionId: actorId } : scope,
              ),
            ).toBe(false);
            expect(await api.trustedElapsedMs()).toBeNull();
            break;
          case "capture":
            expect(await api.validateOnline(async () => scope)).toBe(true);
            expect(JSON.parse(stored!)).toEqual({
              format: 1,
              scope,
              source: before.source,
              elapsedMs: 10,
              bootCount: 1,
            });
            break;
          case "background":
            notify("background");
            expect(await api.trustedElapsedMs()).toBeNull();
            break;
          case "unreadable":
            if (v === "boot")
              m.sample.mockResolvedValueOnce({ ...before, bootCount: 2 });
            else
              stored =
                v === "missing"
                  ? null
                  : v === "shape"
                    ? "{}"
                    : v === "broken"
                      ? "{"
                      : v === "null"
                        ? "null"
                        : JSON.stringify({
                            ...JSON.parse(stored!),
                            scope: { ...scope, sessionId: actorId },
                          });
            expect(await api.restore()).toBe(false);
            expect(await api.trustedElapsedMs()).toBeNull();
            break;
          case "restore":
            m.sample.mockResolvedValue({ ...before, elapsedMs: 60 });
            expect(await api.restore()).toBe(true);
            expect(await api.trustedElapsedMs()).toBe(51);
            expect(m.set).toHaveBeenCalledOnce();
            break;
          case "regress":
            m.sample.mockResolvedValueOnce(
              v === "bad"
                ? null
                : v === "time"
                  ? { ...before, elapsedMs: 9 }
                  : v === "process"
                    ? { ...before, processToken: sessionId }
                    : { ...before, bootCount: 2 },
            );
            expect(await api.trustedElapsedMs()).toBeNull();
            expect(await api.trustedElapsedMs()).toBeNull();
            break;
          case "remove":
            if (v === "failure") m.remove.mockRejectedValueOnce(Error("disk"));
            expect(await api.deleteForPurge()).toBe(v === "ok");
            expect(await api.trustedElapsedMs()).toBeNull();
            break;
          default:
            throw Error(action);
        }
      }
    });
