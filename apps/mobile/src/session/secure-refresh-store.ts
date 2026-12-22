import * as SecureStore from "expo-secure-store";

const DEVICE_KEY = "agenda.verified-device.v1";
const REFRESH_KEY = "agenda.refresh.v1";
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  requireAuthentication: true,
};

/** Separate credentials: signing out removes only the refresh credential. */
export const secureRefreshStore = {
  readDevice: () => SecureStore.getItemAsync(DEVICE_KEY, options),
  writeDevice: (token: string) =>
    SecureStore.setItemAsync(DEVICE_KEY, token, options),
  read: () => SecureStore.getItemAsync(REFRESH_KEY, options),
  write: (value: string) =>
    SecureStore.setItemAsync(REFRESH_KEY, value, options),
  remove: () => SecureStore.deleteItemAsync(REFRESH_KEY, options),
};
