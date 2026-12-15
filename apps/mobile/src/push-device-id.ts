import * as SecureStore from "expo-secure-store";

const key = "agenda.push.device.v1";
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const options: SecureStore.SecureStoreOptions = {
  requireAuthentication: true,
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};
let serial = Promise.resolve();
function run<T>(work: () => Promise<T>): Promise<T> {
  const result = serial.then(work, work);
  serial = result.then(
    () => {},
    () => {},
  );
  return result;
}

/** Opaque installation identifier only; push tokens are never persisted here. */
export function getPushDeviceId(create: boolean): Promise<string | null> {
  return run(async () => {
    const existing = await SecureStore.getItemAsync(key, options);
    if (existing !== null) {
      if (!uuid.test(existing))
        throw new Error("Push device identifier unavailable");
      return existing;
    }
    if (!create) return null;
    if (!globalThis.crypto?.randomUUID)
      throw new Error("Secure identifier unavailable");
    const id = globalThis.crypto.randomUUID();
    if (!uuid.test(id)) throw new Error("Secure identifier unavailable");
    await SecureStore.setItemAsync(key, id, options);
    if ((await SecureStore.getItemAsync(key, options)) !== id)
      throw new Error("Push device identifier unavailable");
    return id;
  });
}
