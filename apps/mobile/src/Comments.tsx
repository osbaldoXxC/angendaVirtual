import { useNativeTheme, makeNativeStyles } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { commentsMessages } from "./comments-messages";
import type { Locale } from "./strings";
import type { createMobileSession } from "./session/mobile-session";

type Comment = {
  id: string;
  authorId: string;
  text: string;
  version: number;
  createdAt: string;
  updatedAt: string;
};
type Mode = "create" | "edit" | "delete";
type Pending = {
  mode: Mode;
  path: string;
  body: Record<string, unknown>;
  expectedId?: string;
  expectedVersion: number;
};
type Status =
  | "invalid"
  | "unavailable"
  | "conflict"
  | "uncertain"
  | "noKey"
  | "success"
  | null;
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Scope is supplied by a freshly authorized appointment detail, not by a user role. */
export function Comments({
  locale,
  session,
  appointmentId,
  appointmentVersion,
  onUnauthorized,
  onScopeLost,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  appointmentId: string;
  appointmentVersion: number;
  onUnauthorized(): void;
  onScopeLost(): void;
}) {
  const { scheme, themed, palette } = useNativeTheme();
  const styles = stylesByScheme[scheme];
  const t = commentsMessages[locale];
  const [items, setItems] = useState<Comment[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [status, setStatus] = useState<Status>(null);
  const [mode, setMode] = useState<Mode>("create");
  const [selected, setSelected] = useState<Comment | null>(null);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  function clearListing() {
    setItems([]);
    setCursor(null);
    setState("idle");
  }
  function clearDraft() {
    setSelected(null);
    setDraft("");
    setMode("create");
  }
  async function load(next?: string) {
    if (pending || flight.current) return;
    const turn = ++generation.current;
    setState("loading");
    setStatus(null);
    if (!next) {
      setItems([]);
      setCursor(null);
    }
    try {
      const path = `/api/v1/appointments/${appointmentId}/comments`;
      const response = await session.read(next ? `${path}/page/${next}` : path);
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        clearListing();
        onUnauthorized();
        return;
      }
      if (response.status === 403 || response.status === 404) {
        clearDraft();
        clearListing();
        onScopeLost();
        return;
      }
      if (!response.ok) {
        setItems([]);
        setCursor(null);
        clearDraft();
        setState("error");
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.items) ||
        !data.items.every(
          (item: Comment) =>
            typeof item?.id === "string" &&
            uuid.test(item.id) &&
            typeof item.authorId === "string" &&
            uuid.test(item.authorId) &&
            typeof item.text === "string" &&
            Number.isInteger(item.version) &&
            item.version > 0 &&
            typeof item.createdAt === "string" &&
            typeof item.updatedAt === "string",
        ) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
        )
      ) {
        setItems([]);
        setCursor(null);
        clearDraft();
        setState("error");
        return;
      }
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
      setState("ready");
    } catch {
      if (turn === generation.current) {
        setItems([]);
        setCursor(null);
        clearDraft();
        setState("error");
      }
    }
  }
  function review() {
    if (pending || flight.current) return;
    if (
      !uuid.test(appointmentId) ||
      !Number.isInteger(appointmentVersion) ||
      appointmentVersion < 1 ||
      ((mode === "create" || mode === "edit") &&
        (!draft.trim() || draft.length > 4096)) ||
      (mode !== "create" && !selected)
    ) {
      setStatus("invalid");
      return;
    }
    if (!globalThis.crypto?.randomUUID) {
      setStatus("noKey");
      return;
    }
    generation.current++;
    setStatus(null);
    setItems([]);
    setCursor(null);
    setState("idle");
    const base = `/api/v1/appointments/${appointmentId}/comments`;
    const common = {
      requestKey: globalThis.crypto.randomUUID(),
      appointmentVersion,
    };
    const operation: Pending =
      mode === "create"
        ? {
            mode,
            path: base,
            body: { ...common, text: draft },
            expectedVersion: 1,
          }
        : {
            mode,
            path: `${base}/${selected!.id}/${mode}`,
            body: {
              ...common,
              commentVersion: selected!.version,
              ...(mode === "delete" ? { confirmed: true } : { text: draft }),
            },
            expectedId: selected!.id,
            expectedVersion: selected!.version + 1,
          };
    setPending(operation);
  }
  async function transmit(operation: Pending) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setStatus(null);
    const turn = generation.current;
    try {
      const response = await session.write(operation.path, operation.body);
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        clearListing();
        onUnauthorized();
        return;
      }
      if (response.status === 200 || response.status === 201) {
        const data = await response.json();
        if (turn !== generation.current) return;
        if (
          typeof data.id !== "string" ||
          !uuid.test(data.id) ||
          (operation.expectedId && data.id !== operation.expectedId) ||
          data.version !== operation.expectedVersion
        ) {
          setStatus("uncertain");
          return;
        }
        setPending(null);
        clearDraft();
        clearListing();
        setStatus("success");
        return;
      }
      if (response.status === 400) {
        setPending(null);
        setStatus("invalid");
        return;
      }
      if ([403, 404, 412].includes(response.status)) {
        setPending(null);
        clearDraft();
        clearListing();
        onScopeLost();
        return;
      }
      if (response.status === 409) {
        setPending(null);
        clearDraft();
        clearListing();
        setStatus("conflict");
        return;
      }
      clearListing();
      clearDraft();
      setStatus(response.status === 503 ? "unavailable" : "uncertain");
    } catch {
      if (turn === generation.current) {
        clearListing();
        clearDraft();
        setStatus("uncertain");
      }
    } finally {
      flight.current = false;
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
      {button(t.load, () => void load(), Boolean(pending))}
      {state === "loading" && (
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {t.loading}
        </Text>
      )}
      {state === "error" && (
        <Text style={themed.text} accessibilityRole="alert">
          {t.error}
        </Text>
      )}
      {state === "ready" && items.length === 0 && (
        <Text style={themed.text}>{t.empty}</Text>
      )}
      {status && (
        <Text
          style={themed.text}
          accessibilityRole={status === "success" ? "text" : "alert"}
          accessibilityLiveRegion="polite"
        >
          {t[status]}
        </Text>
      )}
      {state === "ready" &&
        items.map((item) => (
          <View key={item.id} style={styles.item}>
            <Text style={themed.text} selectable>
              {t.author}: {item.authorId} · {t.revision}: {item.version}
            </Text>
            <Text style={themed.text} selectable>
              {item.text}
            </Text>
            <Text style={themed.text}>
              {t.created}: {fmt(item.createdAt)} · {t.updated}:{" "}
              {fmt(item.updatedAt)}
            </Text>
            {button(
              t.edit,
              () => {
                setMode("edit");
                setSelected(item);
                setDraft(item.text);
                setStatus(null);
              },
              Boolean(pending),
            )}
            {button(
              t.delete,
              () => {
                setMode("delete");
                setSelected(item);
                setDraft("");
                setStatus(null);
              },
              Boolean(pending),
            )}
          </View>
        ))}
      {cursor &&
        state === "ready" &&
        button(t.more, () => void load(cursor), Boolean(pending))}
      {!pending && (
        <View style={styles.item}>
          {mode !== "delete" && (
            <>
              <Text style={themed.text}>{t.text}</Text>
              <TextInput
                placeholderTextColor={palette.muted}
                accessibilityLabel={t.text}
                multiline
                maxLength={4096}
                value={draft}
                onChangeText={setDraft}
                style={[themed.input, styles.input]}
              />
            </>
          )}
          {selected && (
            <Text style={themed.text} selectable>
              {t.author}: {selected.authorId} · {t.revision}: {selected.version}
            </Text>
          )}
          {button(
            mode === "create" ? t.create : mode === "edit" ? t.edit : t.delete,
            review,
          )}
          {mode !== "create" && button(t.back, clearDraft)}
        </View>
      )}
      {pending && !status && (
        <View>
          <Text style={themed.text}>
            {pending.mode === "delete" ? t.deleteWarning : t.warning}
          </Text>
          {pending.mode === "delete" && selected && (
            <Text style={themed.text} selectable>
              {selected.text}
            </Text>
          )}
          {pending.mode !== "delete" &&
            typeof pending.body.text === "string" && (
              <Text style={themed.text} selectable>
                {pending.body.text}
              </Text>
            )}
          {button(t.confirm, () => void transmit(pending))}
          {button(t.back, () => setPending(null))}
        </View>
      )}
      {pending && (status === "unavailable" || status === "uncertain") && (
        <View>
          <Text style={themed.text}>{t.locked}</Text>
          {button(t.retry, () => void transmit(pending))}
        </View>
      )}
    </View>
  );
}
const stylesByScheme = makeNativeStyles((palette) =>
  StyleSheet.create({
    panel: {
      borderTopWidth: 1,
      borderColor: palette.divider,
      paddingTop: 12,
      gap: 10,
    },
    heading: { fontSize: 18, fontWeight: "700", color: palette.text },
    item: {
      gap: 8,
      borderTopWidth: 1,
      borderColor: palette.divider,
      paddingTop: 10,
    },
    input: {
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 6,
      minHeight: 100,
      padding: 12,
      color: palette.text,
      textAlignVertical: "top",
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
