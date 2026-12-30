import { expect, it, vi } from "vitest";
import { createOfflineGate } from "../src/offline/offline-gate";
import { OFFLINE_LEASE_MS } from "../src/offline/policy";
import traces from "../../../docs/operacion/evidencias/I02/T-030c/gate.json";
const variants: Record<string, string[]> = {
  Denied: ["auth", "throw", "clock", "unknown", "expiry", "lock"],
  Failed: ["read", "bytes", "write", "clockRead", "clockWrite"],
  Discarded: ["background", "expiry", "unknown"],
  Purged: ["mark", "purge"],
};
for (const [key, steps] of Object.entries(traces))
  for (const variant of variants[key] ?? ["standard"])
    it(key + " " + variant, async () => {
      const time = vi.fn().mockResolvedValue(10),
        auth = vi.fn().mockResolvedValue(true),
        mark = vi.fn(),
        purge = vi.fn();
      const gate = createOfflineGate({
        trustedElapsedMs: time,
        unlockDevice: auth,
        markPurgeRequired: mark,
        purgeScope: purge,
      });
      const bytes = new Uint8Array([42]),
        waiting = Promise.withResolvers<void>(),
        began = Promise.withResolvers<void>();
      let read!: Promise<Uint8Array | null>,
        write!: Promise<boolean>,
        cleanup!: Promise<boolean[]>;
      for (const [action] of steps) {
        switch (action) {
          case "locked":
            expect(gate.getState()).toBe("locked");
            expect(await gate.read(async () => bytes)).toBeNull();
            expect(await gate.write(async () => {})).toBe(false);
            expect(time).not.toHaveBeenCalled();
            break;
          case "deny":
            if (variant === "auth") auth.mockResolvedValueOnce(false);
            if (variant === "throw")
              auth.mockRejectedValueOnce(Error("cancel"));
            if (variant === "clock")
              time.mockRejectedValueOnce(Error("offline"));
            if (variant === "unknown") time.mockResolvedValueOnce(null);
            if (variant === "expiry")
              time
                .mockResolvedValueOnce(10)
                .mockResolvedValueOnce(OFFLINE_LEASE_MS);
            if (variant === "lock")
              auth.mockImplementationOnce(async () => {
                gate.lock();
                return true;
              });
            expect(await gate.unlock()).toBe(false);
            expect(gate.getState()).toBe("locked");
            if (variant === "expiry") expect(purge).toHaveBeenCalledOnce();
            break;
          case "unlock":
            expect(await gate.unlock()).toBe(true);
            expect(time).toHaveBeenCalledTimes(2);
            expect(gate.getState()).toBe("open");
            break;
          case "failure": {
            const operation = vi.fn().mockRejectedValue(Error("storage"));
            if (variant.startsWith("clock")) time.mockResolvedValueOnce(null);
            if (variant === "bytes")
              operation.mockResolvedValueOnce("not bytes");
            if (variant === "write" || variant === "clockWrite")
              expect(await gate.write(operation)).toBe(false);
            else expect(await gate.read(operation)).toBeNull();
            expect(operation).toHaveBeenCalledTimes(
              variant.startsWith("clock") ? 0 : 1,
            );
            expect(gate.getState()).toBe("locked");
            break;
          }
          case "read":
            read = gate.read(async () => {
              began.resolve();
              await waiting.promise;
              return bytes;
            });
            await began.promise;
            expect(gate.getState()).toBe("open");
            break;
          case "late":
            if (variant === "background") gate.lock();
            else
              time.mockResolvedValueOnce(
                variant === "expiry" ? OFFLINE_LEASE_MS : null,
              );
            waiting.resolve();
            expect(await read).toBeNull();
            expect([...bytes]).toEqual([0]);
            expect(gate.getState()).toBe("locked");
            break;
          case "returnBytes":
            waiting.resolve();
            expect(await read).toEqual(new Uint8Array([42]));
            break;
          case "write":
            expect(await gate.write(async () => {})).toBe(true);
            break;
          case "regress":
            time.mockResolvedValueOnce(9);
            expect(await gate.checkLease()).toEqual({ state: "unverifiable" });
            expect(gate.getState()).toBe("locked");
            expect(await gate.unlock()).toBe(false);
            break;
          case "start":
            write = gate.write(async () => {
              began.resolve();
              await waiting.promise;
            });
            await began.promise;
            break;
          case "purge":
            cleanup = Promise.all([gate.purgeScope(), gate.purgeScope()]);
            expect(await gate.unlock()).toBe(false);
            expect(mark).toHaveBeenCalledOnce();
            expect(purge).not.toHaveBeenCalled();
            expect(gate.getState()).toBe("purge-required");
            break;
          case "settle":
            waiting.resolve();
            expect(await write).toBe(false);
            expect(await cleanup).toEqual([true, true]);
            expect(purge).toHaveBeenCalledOnce();
            expect(gate.getState()).toBe("locked");
            break;
          case "expire":
            time.mockResolvedValueOnce(OFFLINE_LEASE_MS);
            (variant === "mark" ? mark : purge).mockRejectedValueOnce(
              Error("storage"),
            );
            expect(await gate.checkLease()).toEqual({
              state: "expired",
              purgeRequired: true,
            });
            expect(gate.getState()).toBe("purge-required");
            expect(await gate.unlock()).toBe(false);
            break;
          case "retry":
            expect(await gate.purgeScope()).toBe(true);
            expect(gate.getState()).toBe("locked");
            expect(mark).toHaveBeenCalledTimes(2);
            break;
          default:
            throw Error(action);
        }
      }
    });
