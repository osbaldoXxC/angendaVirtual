import { getItemAsync, setItemAsync } from "expo-secure-store";
import { StatusBar, useColorScheme } from "react-native";
import { MobileApp } from "./src/MobileApp";
import {
  NativeThemeProvider,
  useNativeTheme,
  type NativeAppearanceStore,
} from "./src/native-theme";

const appearanceKey = "agenda.appearance.v1";
const appearanceStore: NativeAppearanceStore = {
  read: () => getItemAsync(appearanceKey),
  write: (value) => setItemAsync(appearanceKey, value),
};

function ThemedStatusBar() {
  const { scheme } = useNativeTheme();
  return (
    <StatusBar
      barStyle={scheme === "dark" ? "light-content" : "dark-content"}
    />
  );
}

/** The build host must set an approved HTTPS API origin. */
export default function App() {
  const systemScheme = useColorScheme();
  return (
    <NativeThemeProvider
      systemScheme={systemScheme}
      appearanceStore={appearanceStore}
    >
      <ThemedStatusBar />
      <MobileApp apiOrigin={process.env.EXPO_PUBLIC_API_ORIGIN ?? ""} />
    </NativeThemeProvider>
  );
}
