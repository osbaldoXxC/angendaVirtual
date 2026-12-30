import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { designTokens } from "./theme-tokens";

export type NativeThemePreference = "system" | "light" | "dark";
type Scheme = "light" | "dark";
export type NativeAppearanceStore = {
  read(): Promise<string | null>;
  write(value: NativeThemePreference): Promise<void>;
};
export type NativePalette = {
  readonly [K in keyof typeof designTokens.color.claro]: string;
};

const colors = {
  light: designTokens.color.claro,
  dark: designTokens.color.oscuro,
};
const makeTextStyles = (palette: NativePalette) => ({
  text: { color: palette.text },
  input: {
    color: palette.text,
    backgroundColor: palette.surface,
    borderColor: palette.border,
  },
  outline: { borderColor: palette.border },
});

const schemes = {
  light: {
    scheme: "light" as const,
    palette: colors.light,
    themed: makeTextStyles(colors.light),
  },
  dark: {
    scheme: "dark" as const,
    palette: colors.dark,
    themed: makeTextStyles(colors.dark),
  },
};

const NativeThemeContext = createContext<{
  scheme: Scheme;
  preference: NativeThemePreference;
  setPreference?: (value: NativeThemePreference) => void;
}>({ scheme: "light", preference: "system" });

export function NativeThemeProvider({
  children,
  systemScheme,
  appearanceStore,
}: {
  children: ReactNode;
  systemScheme?: string | null;
  appearanceStore?: NativeAppearanceStore;
}) {
  const [preference, setCurrentPreference] =
    useState<NativeThemePreference>("system");
  const changed = useRef(false);
  const writes = useRef(Promise.resolve());
  useEffect(() => {
    if (!appearanceStore) return;
    let mounted = true;
    void appearanceStore
      .read()
      .then((value) => {
        if (
          mounted &&
          !changed.current &&
          (value === "light" || value === "dark" || value === "system")
        ) {
          setCurrentPreference(value);
        }
      })
      .catch(() => {
        // Settings remain usable in memory if device storage is unavailable.
      });
    return () => {
      mounted = false;
    };
  }, [appearanceStore]);
  function setPreference(value: NativeThemePreference) {
    changed.current = true;
    setCurrentPreference(value);
    if (appearanceStore) {
      writes.current = writes.current
        .then(() => appearanceStore.write(value))
        .catch(() => {});
    }
  }
  const scheme =
    preference === "system"
      ? systemScheme === "dark"
        ? "dark"
        : "light"
      : preference;
  return (
    <NativeThemeContext.Provider value={{ scheme, preference, setPreference }}>
      {children}
    </NativeThemeContext.Provider>
  );
}

export function useNativeTheme() {
  const { scheme, preference, setPreference } = useContext(NativeThemeContext);
  return { ...schemes[scheme], preference, setPreference };
}

/** Build immutable styles once per scheme. A theme change preserves mounted forms. */
export function makeNativeStyles<T>(create: (palette: NativePalette) => T) {
  return { light: create(colors.light), dark: create(colors.dark) };
}
