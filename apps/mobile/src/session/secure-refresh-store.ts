import * as SecureStore from "expo-secure-store";

const REFRESH_KEY = "agenda.refresh.v1";
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  requireAuthentication: true,
};

/** SecureStore is reserved for the refresh credential, never agenda payloads. */
export const secureRefreshStore = {
  read: () => SecureStore.getItemAsync(REFRESH_KEY, options),
  write: (value: string) =>
    SecureStore.setItemAsync(REFRESH_KEY, value, options),
  remove: () => SecureStore.deleteItemAsync(REFRESH_KEY, options),
};
