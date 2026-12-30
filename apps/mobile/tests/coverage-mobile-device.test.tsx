import { expect, it, vi } from "vitest";
import { getPushDeviceId } from "../src/push-device-id";
import { secureRefreshStore } from "../src/session/secure-refresh-store";
import { randomUUID } from "expo-crypto";
import * as store from "expo-secure-store";
import traces from "../../../docs/operacion/evidencias/I02/T-030c/device.json";
vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 3,
}));
vi.mock("expo-crypto", () => ({ randomUUID: vi.fn() }));
const device = "agenda.push.device.v1",
  refresh = "agenda.refresh.v1",
  id = "11111111-1111-4111-8111-111111111111";
const options = { keychainAccessible: 3, requireAuthentication: true };
for (const [name, steps] of Object.entries(traces))
  it(name, async () => {
    const read = vi.mocked(store.getItemAsync),
      write = vi.mocked(store.setItemAsync);
    const pending = Promise.withResolvers<string | null>(),
      requested = Promise.withResolvers<void>();
    let creation!: ReturnType<typeof getPushDeviceId>,
      queued!: ReturnType<typeof getPushDeviceId>;
    for (const [action] of steps) {
      switch (action) {
        case "lookup":
          read.mockResolvedValueOnce(null);
          expect(await getPushDeviceId(false)).toBeNull();
          expect(read).toHaveBeenCalledExactlyOnceWith(device, options);
          expect(write).not.toHaveBeenCalled();
          break;
        case "existing":
          read.mockResolvedValueOnce(id);
          expect(await getPushDeviceId(true)).toBe(id);
          expect(write).not.toHaveBeenCalled();
          break;
        case "invalidStored":
          read.mockResolvedValueOnce("corrupt");
          await expect(getPushDeviceId(true)).rejects.toThrow(
            "Push device identifier unavailable",
          );
          expect(write).not.toHaveBeenCalled();
          break;
        case "invalid":
          read.mockResolvedValueOnce(null);
          vi.mocked(randomUUID).mockReturnValueOnce("bad");
          await expect(getPushDeviceId(true)).rejects.toThrow(
            "Secure identifier unavailable",
          );
          expect(write).not.toHaveBeenCalled();
          break;
        case "create":
          read.mockResolvedValueOnce(null).mockImplementationOnce(() => {
            requested.resolve();
            return pending.promise;
          });
          vi.mocked(randomUUID).mockReturnValueOnce(id);
          creation = getPushDeviceId(true);
          await requested.promise;
          expect(write).toHaveBeenCalledExactlyOnceWith(device, id, options);
          break;
        case "readback":
          read.mockResolvedValueOnce(id);
          queued = getPushDeviceId(true);
          expect(read).toHaveBeenCalledTimes(3);
          pending.resolve(id);
          expect(await creation).toBe(id);
          break;
        case "reuse":
          expect(await queued).toBe(id);
          expect(read).toHaveBeenCalledTimes(4);
          expect(randomUUID).toHaveBeenCalledOnce();
          expect(write).toHaveBeenCalledOnce();
          break;
        case "mismatch":
          pending.resolve(null);
          await expect(creation).rejects.toThrow(
            "Push device identifier unavailable",
          );
          break;
        case "writeRefresh":
          await secureRefreshStore.write("synthetic");
          expect(write).toHaveBeenCalledExactlyOnceWith(
            refresh,
            "synthetic",
            options,
          );
          break;
        case "readRefresh":
          read.mockResolvedValueOnce("synthetic");
          expect(await secureRefreshStore.read()).toBe("synthetic");
          expect(read).toHaveBeenCalledExactlyOnceWith(refresh, options);
          break;
        case "remove":
          await secureRefreshStore.remove();
          expect(store.deleteItemAsync).toHaveBeenCalledExactlyOnceWith(
            refresh,
            options,
          );
          break;
        default:
          throw Error(action);
      }
    }
  });
