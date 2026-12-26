import { makeNativeStyles } from "./native-theme";
import { Pressable, StyleSheet, Text } from "react-native";
import { designTokens } from "./theme-tokens";

const { layout, radius, space, type } = designTokens;

type ActionButtonProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: "primary" | "secondary";
  scheme?: "light" | "dark";
};

export function ActionButton({
  label,
  onPress,
  disabled = false,
  tone = "secondary",
  scheme = "light",
}: ActionButtonProps) {
  const styles = stylesByScheme[scheme];
  const primary = tone === "primary";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary ? styles.primary : styles.secondary,
        pressed && (primary ? styles.primaryPressed : styles.secondaryPressed),
        disabled && styles.disabled,
      ]}
    >
      <Text
        style={[
          [
            styles.label,
            primary && styles.onPrimary,
            disabled && styles.disabledLabel,
          ],
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const stylesByScheme = makeNativeStyles((palette) =>
  StyleSheet.create({
    button: {
      borderColor: palette.border,
      minHeight: layout.touch,
      minWidth: layout.touch,
      paddingHorizontal: space.md,
      paddingVertical: space.sm,
      justifyContent: "center",
      alignItems: "flex-start",
      borderWidth: layout.borderWidth,
      borderRadius: radius.control,
    },
    primary: { backgroundColor: palette.primary, borderColor: palette.primary },
    primaryPressed: { backgroundColor: palette.primaryActive },
    secondary: {
      backgroundColor: palette.secondary,
      borderColor: palette.border,
    },
    secondaryPressed: { backgroundColor: palette.secondaryActive },
    disabled: {
      backgroundColor: palette.disabledSurface,
      borderColor: palette.border,
    },
    onPrimary: { color: palette.onPrimary },
    disabledLabel: { color: palette.disabled },
    label: {
      color: palette.onSecondary,
      fontSize: type.label,
      lineHeight: type.lineLabel,
      fontWeight: "600",
    },
  }),
);
