import { useNativeTheme, makeNativeStyles } from "./native-theme";
import { designTokens } from "./theme-tokens";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { registrationMessages } from "./registration-messages";
import type { Locale } from "./strings";
import type { createMobileSession } from "./session/mobile-session";

type Status = "generic" | "invalid" | "uncertain" | null;

/** No code or password is persisted, logged, or reused after submission. */
export function Registration({
  locale,
  session,
  onBack,
  onComplete,
  onInterrupted,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  onBack(): void;
  onComplete(): void;
  onInterrupted(): void;
}) {
  const { scheme, themed, palette } = useNativeTheme();
  const styles = stylesByScheme[scheme];
  const t = registrationMessages[locale];
  const [step, setStep] = useState<"email" | "verify">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const generation = useRef(0);
  const inFlight = useRef(false);
  useEffect(
    () => () => {
      generation.current++;
      if (inFlight.current) onInterrupted();
    },
    [],
  );

  async function requestCode(resend: boolean) {
    if (inFlight.current || !email.trim()) {
      if (!email.trim()) setStatus("invalid");
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setStatus(null);
    if (resend) setCode("");
    const turn = generation.current;
    try {
      const response = resend
        ? await session.resendRegistration(email)
        : await session.registerAccount(email);
      if (turn !== generation.current) return;
      if (response.status === 202) {
        setStatus("generic");
        setStep("verify");
      } else if (response.status === 400) setStatus("invalid");
      else setStatus("uncertain");
    } catch {
      if (turn === generation.current) setStatus("uncertain");
    } finally {
      inFlight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function verify() {
    if (inFlight.current) return;
    const normalizedLength = Array.from(password.normalize("NFC")).length;
    if (
      !/^[A-Z2-9]{8}$/.test(code) ||
      password !== confirmation ||
      normalizedLength < 12 ||
      normalizedLength > 1024
    ) {
      setStatus("invalid");
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setStatus(null);
    const submittedCode = code;
    const submittedPassword = password;
    const turn = generation.current;
    setCode("");
    setPassword("");
    setConfirmation("");
    try {
      const response = await session.verifyRegistration(
        email,
        submittedCode,
        submittedPassword,
      );
      if (turn !== generation.current) return;
      if (response.status === 204) {
        inFlight.current = false;
        setEmail("");
        onComplete();
        return;
      }
      if (response.status === 400) setStatus("invalid");
      else setStatus("uncertain");
    } catch {
      if (turn === generation.current) setStatus("uncertain");
    } finally {
      inFlight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  const button = (label: string, action: () => void, secondary = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy }}
      disabled={busy}
      onPress={action}
      style={[
        styles.button,
        secondary && styles.secondary,
        busy && styles.disabled,
      ]}
    >
      <Text
        style={[
          themed.text,
          secondary ? styles.secondaryText : styles.buttonText,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={[themed.text, styles.title]}>
        {step === "email" ? t.title : t.verifyTitle}
      </Text>
      <Text style={themed.text}>{step === "email" ? t.intro : t.hint}</Text>
      {status && (
        <Text
          accessibilityRole={status === "generic" ? "text" : "alert"}
          accessibilityLiveRegion="polite"
          style={[themed.text, styles.notice]}
        >
          {t[status]}
        </Text>
      )}
      {busy && (
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {t.busy}
        </Text>
      )}
      {step === "email" ? (
        <>
          <Text style={themed.text}>{t.email}</Text>
          <TextInput
            placeholderTextColor={palette.muted}
            accessibilityLabel={t.email}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            autoComplete="off"
            textContentType="none"
            editable={!busy}
            value={email}
            onChangeText={setEmail}
            style={[themed.input, styles.input]}
          />
          {button(t.continue, () => void requestCode(false))}
        </>
      ) : (
        <>
          <Text style={themed.text}>
            {t.email}: {email}
          </Text>
          <Text style={themed.text}>{t.code}</Text>
          <TextInput
            placeholderTextColor={palette.muted}
            accessibilityLabel={t.code}
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="off"
            textContentType="none"
            maxLength={8}
            editable={!busy}
            value={code}
            onChangeText={(value) => setCode(value.toUpperCase())}
            style={[themed.input, styles.input]}
          />
          <Text style={themed.text}>{t.password}</Text>
          <TextInput
            placeholderTextColor={palette.muted}
            accessibilityLabel={t.password}
            secureTextEntry
            autoComplete="off"
            textContentType="none"
            editable={!busy}
            value={password}
            onChangeText={setPassword}
            style={[themed.input, styles.input]}
          />
          <Text style={themed.text}>{t.confirmPassword}</Text>
          <TextInput
            placeholderTextColor={palette.muted}
            accessibilityLabel={t.confirmPassword}
            secureTextEntry
            autoComplete="off"
            textContentType="none"
            editable={!busy}
            value={confirmation}
            onChangeText={setConfirmation}
            style={[themed.input, styles.input]}
          />
          {button(t.verify, () => void verify())}
          {button(t.resend, () => void requestCode(true), true)}
        </>
      )}
      {button(
        t.back,
        () => {
          setCode("");
          setPassword("");
          setConfirmation("");
          setEmail("");
          onBack();
        },
        true,
      )}
    </View>
  );
}
const { layout, radius, space, type } = designTokens;

const stylesByScheme = makeNativeStyles((palette) =>
  StyleSheet.create({
    panel: {
      backgroundColor: palette.surface,
      borderColor: palette.divider,
      borderWidth: layout.borderWidth,
      borderRadius: radius.control,
      padding: space.lg,
      gap: space.md,
    },
    title: { fontSize: type.section, fontWeight: "700", color: palette.text },
    input: {
      borderWidth: layout.borderWidth,
      borderColor: palette.border,
      borderRadius: radius.control,
      minHeight: layout.touch,
      paddingHorizontal: space.md,
      color: palette.text,
    },
    button: {
      minHeight: layout.touch,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: radius.control,
      backgroundColor: palette.primary,
      justifyContent: "center",
      alignItems: "center",
    },
    secondary: {
      backgroundColor: palette.surface,
      borderColor: palette.border,
      borderWidth: layout.borderWidth,
    },
    disabled: { opacity: 0.6 },
    buttonText: { color: palette.onPrimary, fontWeight: "700" },
    secondaryText: { color: palette.text, fontWeight: "600" },
    notice: {
      padding: space.md,
      borderLeftWidth: 3,
      borderColor: palette.border,
      backgroundColor: palette.infoSurface,
      color: palette.text,
    },
  }),
);
