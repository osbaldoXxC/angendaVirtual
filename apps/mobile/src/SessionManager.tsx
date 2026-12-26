import { useNativeTheme, makeNativeStyles } from "./native-theme";
import { designTokens } from "./theme-tokens";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { sessionMessages } from "./session-messages";
import type { Locale } from "./strings";
import type { createMobileSession } from "./session/mobile-session";

type Session = {
  id: string;
  deviceLabel: string | null;
  createdAt: string;
  lastActivityAt: string;
};
type Props = {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
};

export function SessionManager({ locale, session, onUnauthorized }: Props) {
  const { scheme, themed, palette } = useNativeTheme();
  const styles = stylesByScheme[scheme];
  const t = sessionMessages[locale];
  const [open, setOpen] = useState(false);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [current, setCurrent] = useState("");
  const [selected, setSelected] = useState<Session | null>(null);
  const [status, setStatus] = useState<
    "idle" | "loading" | "error" | "uncertain" | "absent" | "others-revoked"
  >("idle");
  const [confirmOthers, setConfirmOthers] = useState(false);
  const [editingLabel, setEditingLabel] = useState(false);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function load(expectedAbsent?: string) {
    const turn = ++generation.current;
    setSessions([]);
    setCurrent("");
    setStatus("loading");
    try {
      const response = await session.read("/api/v1/auth/sessions");
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        setSessions([]);
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        setStatus(expectedAbsent ? "uncertain" : "error");
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.sessions) ||
        typeof data.currentSessionId !== "string" ||
        data.sessions.some(
          (item: unknown) =>
            !item ||
            typeof item !== "object" ||
            typeof (item as Session).id !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
              (item as Session).id,
            ) ||
            !(
              (item as Session).deviceLabel === null ||
              typeof (item as Session).deviceLabel === "string"
            ) ||
            typeof (item as Session).createdAt !== "string" ||
            typeof (item as Session).lastActivityAt !== "string",
        )
      ) {
        setStatus(expectedAbsent ? "uncertain" : "error");
        return;
      }
      const rows = data.sessions as Session[];
      setSessions(rows);
      setCurrent(data.currentSessionId);
      setStatus(
        expectedAbsent
          ? rows.some((item) => item.id === expectedAbsent)
            ? "uncertain"
            : "absent"
          : "idle",
      );
    } catch {
      if (turn === generation.current)
        setStatus(expectedAbsent ? "uncertain" : "error");
    }
  }
  async function revoke() {
    if (!selected || busy || selected.id === current) return;
    setBusy(true);
    const id = selected.id;
    setSelected(null);
    const turn = generation.current;
    try {
      const response = await session.write(
        `/api/v1/auth/sessions/${id}/revoke`,
        {},
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        setSessions([]);
        onUnauthorized();
        return;
      }
      if (response.status !== 204) {
        setSessions([]);
        setCurrent("");
        setStatus("uncertain");
        return;
      }
      await load(id);
    } catch {
      if (turn === generation.current) {
        setSessions([]);
        setCurrent("");
        setStatus("uncertain");
      }
    } finally {
      setBusy(false);
    }
  }
  async function revokeOthers() {
    if (!confirmOthers || busy) return;
    setBusy(true);
    setConfirmOthers(false);
    const turn = generation.current;
    try {
      const response = await session.write(
        "/api/v1/auth/sessions/revoke-others",
        {},
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        setSessions([]);
        onUnauthorized();
        return;
      }
      setSessions([]);
      setCurrent("");
      setStatus(response.status === 204 ? "others-revoked" : "uncertain");
    } catch {
      if (turn === generation.current) {
        setSessions([]);
        setCurrent("");
        setStatus("uncertain");
      }
    } finally {
      if (turn === generation.current) setBusy(false);
    }
  }
  async function saveLabel() {
    if (!editingLabel || busy) return;
    const value = label.trim();
    if (value.length > 100 || /[\u0000-\u001f\u007f-\u009f]/.test(value)) {
      setStatus("error");
      return;
    }
    setBusy(true);
    const turn = generation.current;
    try {
      const response = await session.write(
        "/api/v1/auth/sessions/current/label",
        { label: value || null },
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      setEditingLabel(false);
      setLabel("");
      if (response.status !== 204) {
        setSessions([]);
        setCurrent("");
        setStatus("uncertain");
        return;
      }
      setBusy(false);
      await load();
    } catch {
      if (turn === generation.current) {
        setEditingLabel(false);
        setLabel("");
        setSessions([]);
        setCurrent("");
        setStatus("uncertain");
      }
    } finally {
      if (turn === generation.current) setBusy(false);
    }
  }
  const fmt = (value: string) => {
    const date = new Date(value);
    return Number.isFinite(date.getTime())
      ? new Intl.DateTimeFormat(locale, {
          dateStyle: "medium",
          timeStyle: "short",
          hour12: true,
        }).format(date)
      : "—";
  };
  const button = (label: string, action: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy || disabled }}
      disabled={busy || disabled}
      onPress={action}
      style={[styles.button, (busy || disabled) && styles.disabled]}
    >
      <Text style={[themed.text, styles.buttonText]}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={[themed.text, styles.heading]}>
        {t.title}
      </Text>
      {!open ? (
        button(t.show, () => {
          setOpen(true);
          void load();
        })
      ) : (
        <>
          {button(t.hide, () => {
            generation.current++;
            setOpen(false);
            setSessions([]);
            setSelected(null);
            setConfirmOthers(false);
            setEditingLabel(false);
            setLabel("");
            setCurrent("");
            setStatus("idle");
          })}
          {status === "loading" && (
            <Text style={themed.text} accessibilityLiveRegion="polite">
              {t.loading}
            </Text>
          )}
          {status === "error" && (
            <Text style={themed.text} accessibilityRole="alert">
              {t.error}
            </Text>
          )}
          {status === "uncertain" && (
            <Text style={themed.text} accessibilityRole="alert">
              {t.uncertain}
            </Text>
          )}
          {status === "absent" && (
            <Text style={themed.text} accessibilityLiveRegion="polite">
              {t.absent}
            </Text>
          )}
          {status === "others-revoked" && (
            <Text style={themed.text} accessibilityLiveRegion="polite">
              {t.othersRevoked}
            </Text>
          )}
          {(status === "error" ||
            status === "uncertain" ||
            status === "others-revoked") &&
            button(t.refresh, () => void load())}
          {sessions.some((item) => item.id !== current) &&
            !selected &&
            !confirmOthers &&
            !editingLabel &&
            button(t.closeOthers, () => setConfirmOthers(true))}
          {confirmOthers && (
            <View style={styles.session}>
              <Text style={themed.text}>{t.confirmOthersText}</Text>
              {button(t.confirm, () => void revokeOthers())}
              {button(t.cancel, () => setConfirmOthers(false))}
            </View>
          )}
          {editingLabel && (
            <View style={styles.session}>
              <Text style={themed.text}>{t.deviceLabel}</Text>
              <TextInput
                placeholderTextColor={palette.muted}
                accessibilityLabel={t.deviceLabel}
                editable={!busy}
                value={label}
                maxLength={100}
                onChangeText={setLabel}
                style={[themed.input, { borderWidth: 1, padding: 8 }]}
              />
              <Text style={themed.text}>{t.labelHelp}</Text>
              {button(t.saveLabel, () => void saveLabel())}
              {button(t.cancel, () => {
                setEditingLabel(false);
                setLabel("");
              })}
            </View>
          )}
          {sessions.map((item) => (
            <View key={item.id} style={styles.session}>
              <Text style={[themed.text, styles.label]}>
                {item.deviceLabel || t.unnamed}
                {item.id === current ? ` · ${t.current}` : ""}
              </Text>
              <Text style={themed.text}>
                {t.created}: {fmt(item.createdAt)}
              </Text>
              <Text style={themed.text}>
                {t.activity}: {fmt(item.lastActivityAt)}
              </Text>
              {item.id === current &&
                button(
                  t.editLabel,
                  () => {
                    setLabel(item.deviceLabel ?? "");
                    setEditingLabel(true);
                  },
                  editingLabel || selected !== null || confirmOthers,
                )}
              {item.id !== current &&
                button(
                  t.closeOther,
                  () => setSelected(item),
                  selected !== null || confirmOthers || editingLabel,
                )}
            </View>
          ))}
          {selected && (
            <View style={styles.session}>
              <Text style={themed.text}>{t.confirmText}</Text>
              <Text style={[themed.text, styles.label]}>
                {selected.deviceLabel || t.unnamed}
              </Text>
              <Text style={themed.text}>
                {t.created}: {fmt(selected.createdAt)}
              </Text>
              <Text style={themed.text}>
                {t.activity}: {fmt(selected.lastActivityAt)}
              </Text>
              {button(t.confirm, () => void revoke())}
              {button(t.cancel, () => setSelected(null))}
            </View>
          )}
        </>
      )}
    </View>
  );
}
const { layout, radius, space } = designTokens;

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
    heading: { fontSize: 20, fontWeight: "700", color: palette.text },
    label: { color: palette.text, fontWeight: "700" },
    session: {
      borderTopWidth: 1,
      borderColor: palette.divider,
      paddingTop: 12,
      gap: 6,
    },
    button: {
      minHeight: layout.touch,
      paddingHorizontal: space.md,
      paddingVertical: 10,
      borderRadius: radius.control,
      borderColor: palette.border,
      borderWidth: layout.borderWidth,
      justifyContent: "center",
    },
    disabled: { opacity: 0.6 },
    buttonText: { color: palette.text, fontWeight: "600" },
  }),
);
