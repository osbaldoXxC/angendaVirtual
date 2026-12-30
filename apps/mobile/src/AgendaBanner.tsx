import { images } from "./brand-assets";
import { useEffect, useState } from "react";
import { Image, ImageBackground, StyleSheet, Text, View } from "react-native";
import { agendaAmbience } from "../../../config/agenda-ambience";
import { makeNativeStyles, useNativeTheme } from "./native-theme";
import type { Locale } from "./strings";
import { designTokens } from "./theme-tokens";

const { layout, radius, space, type } = designTokens;

export function AgendaBanner({ locale }: { locale: Locale }) {
  const { scheme } = useNativeTheme();
  const styles = byScheme[scheme];
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const date = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(now);
  return (
    <ImageBackground
      source={images[agendaAmbience(now)]}
      style={styles.banner}
      resizeMode="cover"
    >
      <View style={styles.label}>
        <Text style={styles.date}>
          {date.charAt(0).toLocaleUpperCase(locale) + date.slice(1)}
        </Text>
      </View>
      <Image
        source={images.ari}
        style={styles.mascot}
        resizeMode="contain"
        accessible={false}
        importantForAccessibility="no"
      />
    </ImageBackground>
  );
}

const byScheme = makeNativeStyles((palette) =>
  StyleSheet.create({
    banner: {
      minHeight: layout.bannerHeight,
      backgroundColor: palette.bannerBase,
      borderColor: palette.divider,
      borderWidth: layout.borderWidth,
      borderRadius: radius.panel,
      overflow: "hidden",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      padding: space.md,
      gap: space.sm,
    },
    label: {
      flexShrink: 1,
      padding: space.sm,
      borderRadius: radius.control,
      backgroundColor: palette.bannerScrim,
    },
    date: {
      color: palette.bannerText,
      fontSize: type.title,
      lineHeight: type.lineTitle,
      fontWeight: "700",
    },
    mascot: {
      width: layout.bannerMascot,
      height: layout.bannerMascot,
    },
  }),
);
