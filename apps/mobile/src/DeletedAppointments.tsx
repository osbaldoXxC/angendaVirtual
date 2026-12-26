import { useNativeTheme, makeNativeStyles } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { deletedMessages } from "./deleted-messages";
import type { Locale } from "./strings";
import type { createMobileSession } from "./session/mobile-session";

type Deleted = {
  id: string;
  title: string;
  startsAt: string;
  deletedAt: string;
  restorableUntil: string;
  version: number;
};
type Pending = { id: string; baseVersion: number; requestKey: string };
type Status =
  | "idle"
  | "loading"
  | "ready"
  | "error"
  | "success"
  | "conflict"
  | "unavailable"
  | "uncertain"
  | "unavailableKey";
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function DeletedAppointments({
  locale,
  session,
  onUnauthorized,
  onChanged,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
  onChanged(): void;
}) {
  const { scheme, themed } = useNativeTheme();
  const styles = stylesByScheme[scheme];
  const t = deletedMessages[locale];
  const [items, setItems] = useState<Deleted[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<Deleted | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const inFlight = useRef(false);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function load(next?: string) {
    const turn = ++generation.current;
    setStatus("loading");
    setSelected(null);
    if (!next) {
      setItems([]);
      setCursor(null);
    }
    try {
      const response = await session.read(
        next
          ? `/api/v1/appointments/deleted/page/${next}`
          : "/api/v1/appointments/deleted",
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        setItems([]);
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        setItems([]);
        setCursor(null);
        setStatus("error");
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.items) ||
        !data.items.every(
          (item: Deleted) =>
            typeof item?.id === "string" &&
            uuid.test(item.id) &&
            typeof item.title === "string" &&
            typeof item.startsAt === "string" &&
            typeof item.deletedAt === "string" &&
            typeof item.restorableUntil === "string" &&
            Number.isInteger(item.version) &&
            item.version > 0,
        ) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
        )
      ) {
        setItems([]);
        setCursor(null);
        setStatus("error");
        return;
      }
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
      setStatus("ready");
    } catch {
      if (turn === generation.current) {
        setItems([]);
        setCursor(null);
        setStatus("error");
      }
    }
  }
  async function transmit(operation: Pending) {
    if (inFlight.current) return;
    inFlight.current = true;
    const turn = generation.current;
    setBusy(true);
    setStatus("loading");
    try {
      const response = await session.write(
        `/api/v1/appointments/${operation.id}/restore`,
        {
          requestKey: operation.requestKey,
          baseVersion: operation.baseVersion,
          confirmed: true,
        },
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        setItems([]);
        onUnauthorized();
        return;
      }
      if (response.status === 200) {
        const data = await response.json();
        if (turn !== generation.current) return;
        if (
          !Number.isInteger(data.version) ||
          data.version !== operation.baseVersion + 1
        ) {
          setStatus("uncertain");
          return;
        }
        setPending(null);
        setSelected(null);
        setItems([]);
        setCursor(null);
        setStatus("success");
        onChanged();
        return;
      }
      if ([400, 404, 409, 412].includes(response.status)) {
        setPending(null);
        setSelected(null);
        setItems([]);
        setCursor(null);
        setStatus("conflict");
        return;
      }
      setStatus(response.status === 503 ? "unavailable" : "uncertain");
    } catch {
      if (turn === generation.current) setStatus("uncertain");
    } finally {
      inFlight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  function confirm() {
    if (!selected || pending || busy || inFlight.current) return;
    if (!globalThis.crypto?.randomUUID) {
      setStatus("unavailableKey");
      return;
    }
    const operation = {
      id: selected.id,
      baseVersion: selected.version,
      requestKey: globalThis.crypto.randomUUID(),
    };
    setPending(operation);
    void transmit(operation);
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
      <Text style={themed.text}>{t.description}</Text>
      {button(t.load, () => void load(), Boolean(pending))}
      {status === "loading" && (
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {t.loading}
        </Text>
      )}
      {status === "ready" && items.length === 0 && (
        <Text style={themed.text}>{t.empty}</Text>
      )}
      {[
        "error",
        "conflict",
        "unavailable",
        "uncertain",
        "unavailableKey",
        "success",
      ].includes(status) && (
        <Text
          style={themed.text}
          accessibilityRole={status === "success" ? "text" : "alert"}
          accessibilityLiveRegion="polite"
        >
          {
            t[
              status as
                | "error"
                | "conflict"
                | "unavailable"
                | "uncertain"
                | "unavailableKey"
                | "success"
            ]
          }
        </Text>
      )}
      {status === "ready" &&
        items.map((item) => (
          <View key={item.id} style={styles.item}>
            <Text style={[themed.text, styles.label]}>{item.title}</Text>
            <Text style={themed.text}>
              {t.startsAt}: {fmt(item.startsAt)}
            </Text>
            <Text style={themed.text}>
              {t.deletedAt}: {fmt(item.deletedAt)}
            </Text>
            <Text style={themed.text}>
              {t.until}: {fmt(item.restorableUntil)}
            </Text>
            {button(
              t.restore,
              () => setSelected(item),
              Boolean(pending) || Boolean(selected),
            )}
          </View>
        ))}
      {status === "ready" &&
        cursor &&
        button(
          t.more,
          () => void load(cursor),
          Boolean(pending) || Boolean(selected),
        )}
      {selected && !pending && (
        <View style={styles.item}>
          <Text style={themed.text}>{t.warning}</Text>
          <Text style={[themed.text, styles.label]}>{selected.title}</Text>
          {button(t.confirm, confirm)}
          {button(t.back, () => setSelected(null))}
        </View>
      )}
      {pending &&
        (status === "unavailable" || status === "uncertain") &&
        button(t.retry, () => void transmit(pending))}
    </View>
  );
}
const stylesByScheme = makeNativeStyles((palette) =>
  StyleSheet.create({
    panel: {
      backgroundColor: palette.surface,
      borderColor: palette.divider,
      borderWidth: 1,
      borderRadius: 8,
      padding: 18,
      gap: 12,
    },
    heading: { fontSize: 20, fontWeight: "700", color: palette.text },
    label: { color: palette.text, fontWeight: "700" },
    item: {
      borderTopWidth: 1,
      borderColor: palette.divider,
      paddingTop: 12,
      gap: 6,
    },
    button: {
      minHeight: 44,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 6,
      borderColor: palette.border,
      borderWidth: 1,
      justifyContent: "center",
    },
    disabled: { opacity: 0.6 },
    buttonText: { color: palette.text, fontWeight: "600" },
  }),
);
