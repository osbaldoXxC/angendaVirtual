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
      <Text style={secondary ? styles.secondaryText : styles.buttonText}>
        {label}
      </Text>
    </Pressable>
  );
  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.title}>
        {step === "email" ? t.title : t.verifyTitle}
      </Text>
      <Text>{step === "email" ? t.intro : t.hint}</Text>
      {status && (
        <Text
          accessibilityRole={status === "generic" ? "text" : "alert"}
          accessibilityLiveRegion="polite"
          style={styles.notice}
        >
          {t[status]}
        </Text>
      )}
      {busy && <Text accessibilityLiveRegion="polite">{t.busy}</Text>}
      {step === "email" ? (
        <>
          <Text>{t.email}</Text>
          <TextInput
            accessibilityLabel={t.email}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            autoComplete="off"
            textContentType="none"
            editable={!busy}
            value={email}
            onChangeText={setEmail}
            style={styles.input}
          />
          {button(t.continue, () => void requestCode(false))}
        </>
      ) : (
        <>
          <Text>
            {t.email}: {email}
          </Text>
          <Text>{t.code}</Text>
          <TextInput
            accessibilityLabel={t.code}
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="off"
            textContentType="none"
            maxLength={8}
            editable={!busy}
            value={code}
            onChangeText={(value) => setCode(value.toUpperCase())}
            style={styles.input}
          />
          <Text>{t.password}</Text>
          <TextInput
            accessibilityLabel={t.password}
            secureTextEntry
            autoComplete="off"
            textContentType="none"
            editable={!busy}
            value={password}
            onChangeText={setPassword}
            style={styles.input}
          />
          <Text>{t.confirmPassword}</Text>
          <TextInput
            accessibilityLabel={t.confirmPassword}
            secureTextEntry
            autoComplete="off"
            textContentType="none"
            editable={!busy}
            value={confirmation}
            onChangeText={setConfirmation}
            style={styles.input}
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
const styles = StyleSheet.create({
  panel: {
    backgroundColor: "#fff",
    borderColor: "#d9dce8",
    borderWidth: 1,
    borderRadius: 8,
    padding: 18,
    gap: 12,
  },
  title: { fontSize: 24, fontWeight: "700", color: "#1e1b4b" },
  input: {
    borderWidth: 1,
    borderColor: "#9ca3b5",
    borderRadius: 6,
    minHeight: 48,
    paddingHorizontal: 12,
    color: "#1e1b4b",
  },
  button: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 6,
    backgroundColor: "#3730a3",
    justifyContent: "center",
    alignItems: "center",
  },
  secondary: {
    backgroundColor: "#fff",
    borderColor: "#4338ca",
    borderWidth: 1,
  },
  disabled: { opacity: 0.6 },
  buttonText: { color: "#fff", fontWeight: "700" },
  secondaryText: { color: "#312e81", fontWeight: "600" },
  notice: {
    padding: 12,
    borderLeftWidth: 3,
    borderColor: "#4338ca",
    backgroundColor: "#edeefe",
    color: "#1e1b4b",
  },
});
