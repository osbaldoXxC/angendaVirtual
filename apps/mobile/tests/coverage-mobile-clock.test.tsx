import { it, expect, vi } from "vitest";
import { createMonotonicClockCandidate } from "../src/offline/monotonic-clock-candidate";
import traces from "../../../docs/operacion/evidencias/I02/T-030c/clock.json";
const native = vi.hoisted(() => ({
  module: vi.fn(),
  remove: vi.fn(),
  platform: { OS: "android" },
  app: { currentState: "active", addEventListener: vi.fn() },
}));
vi.mock("expo", () => ({ requireOptionalNativeModule: native.module }));
vi.mock("react-native", () => ({
  AppState: native.app,
  Platform: native.platform,
}));
const actorId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  ownerId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  sessionId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const scope = { origin: "https://example.test", actorId, ownerId, sessionId };
const changed = [
  { origin: "not-url" },
  { origin: "http://example.test" },
  { origin: "https://example.test/path" },
  { origin: "https://other.test" },
  { actorId: "bad" },
  { actorId: ownerId },
  { ownerId: actorId },
  { sessionId: ownerId },
];
for (const os of ["android", "ios"])
  for (const [key, steps] of Object.entries(traces)) {
    const base = {
      processToken: actorId,
      bootCount: os === "ios" ? null : 1,
      source:
        os === "ios"
          ? "ios.machContinuousTime.processOnly"
          : "android.elapsedRealtime.bootCount",
      elapsedMs: 100,
    };
    const bad = [
      null,
      {},
      { ...base, processToken: "bad" },
      { ...base, source: "other" },
      { ...base, elapsedMs: -1 },
      { ...base, elapsedMs: 1.5 },
      { ...base, bootCount: -1 },
    ];
    const variants: Record<string, unknown[]> = {
      Invalid: [
        ...bad,
        "missing",
        "exception",
        "background",
        "sampleError",
        ...changed.slice(0, 3).map((s) => s.origin),
      ],
      Refused: [null, "exception", ...changed],
      Interrupted: ["invalidate", "dispose", "background"],
      Lost: [
        ...bad,
        { ...base, elapsedMs: 99 },
        { ...base, processToken: sessionId },
        ...(os === "android" ? [{ ...base, bootCount: 2 }] : []),
      ],
      Cleared: ["invalidate", "dispose", "background"],
    };
    for (const [index, variant] of (variants[key] ?? ["normal"]).entries())
      it([os, key, index].join(" "), async () => {
        native.platform.OS = os;
        native.app.currentState = "active";
        const sample = vi.fn(),
          read = vi.fn(),
          waiting = Promise.withResolvers<typeof scope | null>(),
          began = Promise.withResolvers<void>();
        let notify!: (state: string) => void;
        native.app.addEventListener.mockImplementationOnce((_, fn) => {
          notify = fn;
          return { remove: native.remove };
        });
        native.module.mockReset().mockImplementationOnce(() => {
          if (variant === "exception" && key === "Invalid")
            throw Error("native");
          return variant === "missing" ? null : { sample };
        });
        let api!: ReturnType<typeof createMonotonicClockCandidate>,
          validation!: Promise<boolean>;
        for (const [action] of steps) {
          switch (action) {
            case "open":
              api = createMonotonicClockCandidate(
                key === "Invalid" &&
                  typeof variant === "string" &&
                  /url|http/.test(variant)
                  ? { ...scope, origin: variant }
                  : scope,
              );
              expect(await api.trustedElapsedMs()).toBeNull();
              break;
            case "invalid":
              if (variant === "background")
                native.app.currentState = "background";
              if (variant === "sampleError")
                sample.mockRejectedValueOnce(Error("native"));
              else sample.mockResolvedValueOnce(variant);
              expect(await api.validateOnline(read)).toBe(false);
              expect(read).not.toHaveBeenCalled();
              break;
            case "begin":
              sample.mockResolvedValueOnce(base);
              read.mockImplementationOnce(() => {
                began.resolve();
                return waiting.promise;
              });
              validation = api.validateOnline(read);
              await Promise.race([began.promise, validation]);
              expect(await api.validateOnline(read)).toBe(false);
              expect(read).toHaveBeenCalledOnce();
              break;
            case "refuse":
              if (variant === "exception") waiting.reject(Error("offline"));
              else
                waiting.resolve(
                  variant === null
                    ? null
                    : { ...scope, ...(variant as object) },
                );
              expect(await validation).toBe(false);
              break;
            case "accept":
              sample.mockResolvedValueOnce({ ...base, elapsedMs: 150 });
              waiting.resolve({ ...scope, actorId: actorId.toUpperCase() });
              expect(await validation).toBe(true);
              break;
            case "elapse":
              sample.mockResolvedValueOnce({ ...base, elapsedMs: 201 });
              expect(await api.trustedElapsedMs()).toBe(102);
              break;
            case "breakContinuity":
              sample.mockResolvedValueOnce(variant);
              expect(await api.trustedElapsedMs()).toBeNull();
              expect(sample).toHaveBeenCalledTimes(3);
              break;
            case "interrupt":
            case "clear":
              if (variant === "dispose") {
                api.dispose();
                expect(native.remove).toHaveBeenCalledOnce();
                expect(await api.validateOnline(read)).toBe(false);
              } else if (variant === "background") notify("background");
              else api.invalidate();
              if (action === "interrupt") {
                waiting.resolve(scope);
                expect(await validation).toBe(false);
              }
              break;
            default:
              throw Error(action);
          }
        }
        if (key !== "Measured") expect(await api.trustedElapsedMs()).toBeNull();
      });
  }
