import { expect, it, vi } from "vitest";
import { createMobileSttSession } from "../src/stt/mobile-stt-session";
import { createMobileSession } from "../src/session/mobile-session";
import traces from "../../../docs/operacion/evidencias/I02/T-030c/voice.json";
vi.mock("../src/session/mobile-session", () => ({
  createMobileSession: vi.fn(),
}));
const unavailable = { status: "unavailable" } as const,
  active = { status: "active", id: "session-a" };
const review = {
  status: "review_required",
  text: "Cita de prueba",
  revision: 2,
} as const;
for (const [key, steps] of Object.entries(traces)) {
  const actions = [
    "lock",
    "cancelSpeech",
    "purge",
    "signOut",
    "verify",
    "resumeAfterDeviceAuthentication",
  ];
  for (const variant of key === "Cancelled" || key === "Released"
    ? actions
    : key === "Failed"
      ? ["stale", "invalid", "unavailable", "error"]
      : key === "Lost" || key === "Changed"
        ? ["other", "login", "error"]
        : ["normal"]) {
    it(key + " " + variant, async () => {
      const loadCurrentSession = vi.fn(),
        lock = vi.fn(),
        purge = vi.fn(),
        signOut = vi.fn(),
        verify = vi.fn(),
        resumeAfterDeviceAuthentication = vi.fn();
      const base = {
        loadCurrentSession,
        lock,
        purge,
        signOut,
        verify,
        resumeAfterDeviceAuthentication,
      };
      vi.mocked(createMobileSession).mockReturnValue(
        base as unknown as ReturnType<typeof createMobileSession>,
      );
      const api = createMobileSttSession("https://example.test", {
        read: vi.fn(),
        write: vi.fn(),
        remove: vi.fn(),
      });
      const first = Promise.withResolvers<typeof active>(),
        second = Promise.withResolvers<typeof active>(),
        result = Promise.withResolvers<
          typeof review | { status: "invalid" | "unavailable" | "stale" }
        >();
      const running = Promise.withResolvers<AbortSignal>(),
        rechecking = Promise.withResolvers<void>();
      const run = vi.fn((signal: AbortSignal) => {
        running.resolve(signal);
        return result.promise;
      });
      let speech!: ReturnType<typeof api.transcribe>, signal!: AbortSignal;
      const lose = (gate: typeof first) => {
        if (variant === "error") gate.reject(Error("offline"));
        else
          gate.resolve(
            variant === "other"
              ? { ...active, id: "session-b" }
              : { status: "login", id: "" },
          );
      };
      for (const [action] of steps) {
        switch (action) {
          case "empty":
            expect(await api.transcribe("", run)).toEqual(unavailable);
            expect(loadCurrentSession).not.toHaveBeenCalled();
            break;
          case "start":
            loadCurrentSession
              .mockReturnValueOnce(first.promise)
              .mockImplementationOnce(() => {
                rechecking.resolve();
                return second.promise;
              });
            speech = api.transcribe(active.id, run);
            expect(loadCurrentSession).toHaveBeenCalledOnce();
            expect(run).not.toHaveBeenCalled();
            break;
          case "refuse":
            lose(first);
            expect(await speech).toEqual(unavailable);
            expect(run).not.toHaveBeenCalled();
            break;
          case "run":
            first.resolve(active);
            signal = await running.promise;
            expect(signal.aborted).toBe(false);
            expect(run).toHaveBeenCalledExactlyOnceWith(signal);
            break;
          case "busy":
            expect(await api.transcribe(active.id, run)).toEqual(unavailable);
            expect(run).toHaveBeenCalledOnce();
            break;
          case "cancel":
          case "release":
            if (variant === "verify")
              api.verify({} as Parameters<typeof api.verify>[0]);
            else
              api[
                variant as
                  | "lock"
                  | "purge"
                  | "signOut"
                  | "resumeAfterDeviceAuthentication"
                  | "cancelSpeech"
              ]();
            expect(signal.aborted).toBe(true);
            if (variant !== "cancelSpeech")
              expect(base[variant as keyof typeof base]).toHaveBeenCalledOnce();
            if (action === "cancel") {
              result.resolve(review);
              expect(await speech).toEqual(unavailable);
              expect(loadCurrentSession).toHaveBeenCalledOnce();
            }
            break;
          case "failed":
            if (variant === "error") result.reject(Error("transport"));
            else
              result.resolve({
                status: variant as "invalid" | "unavailable" | "stale",
              });
            expect(await speech).toEqual(unavailable);
            expect(signal.aborted).toBe(true);
            break;
          case "finish":
            result.resolve(review);
            await rechecking.promise;
            expect(loadCurrentSession).toHaveBeenCalledTimes(2);
            break;
          case "changed":
            lose(second);
            expect(await speech).toEqual(unavailable);
            expect(signal.aborted).toBe(true);
            break;
          case "review":
            second.resolve(active);
            expect(await speech).toEqual(review);
            expect(signal.aborted).toBe(false);
            break;
          case "replace":
            loadCurrentSession.mockResolvedValue(active);
            expect(
              await api.transcribe(active.id, async () => unavailable),
            ).toEqual(unavailable);
            expect(signal.aborted).toBe(true);
            break;
          default:
            throw Error(action);
        }
      }
    });
  }
}
