import {
  Image,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { connectionMessages } from "../../../config/connection-messages";
import { images } from "./brand-assets";
import { makeNativeStyles } from "./native-theme";
import type { Locale } from "./strings";

export function ConnectionScreen({
  locale,
  scheme,
  changeLanguage,
  toggleTheme,
  retry,
  signIn,
  openLocal,
}: {
  locale: Locale;
  scheme: "light" | "dark";
  changeLanguage: () => void;
  toggleTheme?: () => void;
  retry: () => void;
  signIn: () => void;
  openLocal?: () => void;
}) {
  const t = connectionMessages[locale];
  const styles = byScheme[scheme];
  const dark = scheme === "dark";
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <Image
          source={images.mark}
          style={styles.mark}
          resizeMode="contain"
          accessible={false}
        />
        <Text style={styles.brand}>
          Agenda <Text style={styles.accent}>Virtual</Text>
        </Text>
        <Pressable
          accessibilityLabel={t.changeLanguage}
          accessibilityRole="button"
          onPress={changeLanguage}
          style={styles.tool}
        >
          <Text style={styles.language}>
            {locale === "es-MX" ? "EN" : "ES"}
          </Text>
        </Pressable>
        {toggleTheme && (
          <Pressable
            accessibilityLabel={dark ? t.light : t.dark}
            accessibilityRole="button"
            onPress={toggleTheme}
            style={styles.tool}
          >
            <Text style={styles.theme}>{dark ? "☀" : "☾"}</Text>
          </Pressable>
        )}
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.card}>
          <Image
            source={images.offline}
            style={styles.illustration}
            resizeMode="contain"
            accessible={false}
          />
          <Text accessibilityRole="header" style={styles.title}>
            {t.title}
          </Text>
          <Text accessibilityRole="alert" style={styles.detail}>
            {t.detail}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.retry}
            style={({ pressed }) => [
              styles.action,
              styles.primary,
              pressed && styles.pressed,
            ]}
            onPress={retry}
          >
            <Text style={styles.primaryText}>↻ {t.retry}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.signIn}
            style={({ pressed }) => [
              styles.action,
              styles.secondary,
              pressed && styles.secondaryPressed,
            ]}
            onPress={signIn}
          >
            <Text style={styles.secondaryText}>← {t.signIn}</Text>
          </Pressable>
          {openLocal && (
            <Pressable
              accessibilityRole="button"
              onPress={openLocal}
              style={styles.action}
            >
              <Text style={[styles.secondaryText, styles.accent]}>
                {t.local}
              </Text>
            </Pressable>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const byScheme = makeNativeStyles((palette) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: palette.canvas },
    header: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: palette.surface,
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderBottomWidth: 1,
      borderColor: palette.divider,
    },
    mark: { width: 34, height: 34, marginRight: 6 },
    brand: { flex: 1, fontSize: 17, fontWeight: "800", color: palette.text },
    accent: { color: palette.info },
    tool: {
      minHeight: 44,
      minWidth: 44,
      alignItems: "center",
      justifyContent: "center",
    },
    language: { fontSize: 15, fontWeight: "700", color: palette.text },
    theme: { fontSize: 26, color: palette.text },
    body: {
      flexGrow: 1,
      paddingHorizontal: 16,
      paddingVertical: 24,
      justifyContent: "center",
      alignItems: "center",
    },
    card: {
      width: "100%",
      maxWidth: 480,
      alignItems: "center",
      backgroundColor: palette.surface,
      borderColor: palette.divider,
      borderWidth: 1.5,
      borderRadius: 24,
      paddingHorizontal: 18,
      paddingTop: 12,
      paddingBottom: 22,
    },
    illustration: { width: "100%", aspectRatio: 1.5 },
    title: {
      fontSize: 25,
      fontWeight: "800",
      textAlign: "center",
      color: palette.text,
    },
    detail: {
      fontSize: 16,
      lineHeight: 22,
      textAlign: "center",
      color: palette.muted,
      marginTop: 10,
      marginBottom: 14,
    },
    action: {
      width: "100%",
      minHeight: 50,
      marginTop: 10,
      justifyContent: "center",
      alignItems: "center",
      padding: 10,
      borderRadius: 14,
    },
    primary: { backgroundColor: palette.primary },
    pressed: { backgroundColor: palette.primaryActive },
    primaryText: {
      color: palette.onPrimary,
      fontWeight: "700",
      fontSize: 17,
      textAlign: "center",
    },
    secondary: { borderWidth: 1.5, borderColor: palette.border },
    secondaryPressed: { backgroundColor: palette.secondaryActive },
    secondaryText: {
      color: palette.text,
      fontWeight: "700",
      fontSize: 17,
      textAlign: "center",
    },
  }),
);
