import { useNativeTheme, makeNativeStyles } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { assignmentMessages } from "./assignment-messages";
import type { Locale } from "./strings";
import type { createMobileSession } from "./session/mobile-session";

type Pending = { assigneeId: string; requestKey: string; baseVersion: number };
type Link = { id: string; assistantId: string; role: "OWNER" | "ASSISTANT" };
type Status =
  | "invalid"
  | "unavailable"
  | "conflict"
  | "denied"
  | "uncertain"
  | "noKey"
  | "success"
  | null;
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function AssignResponsible({
  locale,
  session,
  appointmentId,
  baseVersion,
  onUnauthorized,
  onChanged,
  onClose,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  appointmentId: string;
  baseVersion: number;
  onUnauthorized(): void;
  onChanged(): void;
  onClose(): void;
}) {
  const { scheme, themed, palette } = useNativeTheme();
  const styles = stylesByScheme[scheme];
  const t = assignmentMessages[locale];
  const [assigneeId, setAssigneeId] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [links, setLinks] = useState<Link[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [linksState, setLinksState] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [busy, setBusy] = useState(false);
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function load(next?: string) {
    const turn = ++generation.current;
    setLinksState("loading");
    if (!next) {
      setLinks([]);
      setCursor(null);
    }
    try {
      const response = await session.read(
        next
          ? `/api/v1/assistant-links/page/${next}`
          : "/api/v1/assistant-links/",
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        setLinks([]);
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        setLinks([]);
        setCursor(null);
        setLinksState("error");
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.items) ||
        !data.items.every(
          (item: Link) =>
            typeof item.id === "string" &&
            uuid.test(item.id) &&
            typeof item.assistantId === "string" &&
            uuid.test(item.assistantId) &&
            (item.role === "OWNER" || item.role === "ASSISTANT"),
        ) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
        )
      ) {
        setLinks([]);
        setCursor(null);
        setLinksState("error");
        return;
      }
      const own = data.items.filter((item: Link) => item.role === "OWNER");
      setLinks((old) => (next ? [...old, ...own] : own));
      setCursor(data.nextCursor);
      setLinksState("ready");
    } catch {
      if (turn === generation.current) {
        setLinks([]);
        setCursor(null);
        setLinksState("error");
      }
    }
  }
  async function selectSelf() {
    if (flight.current || pending || busy) return;
    flight.current = true;
    setBusy(true);
    setStatus(null);
    const turn = ++generation.current;
    setLinksState("idle");
    setLinks([]);
    setCursor(null);
    try {
      const response = await session.read("/api/v1/appointments/mine");
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        setStatus("unavailable");
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (typeof data.ownerId !== "string" || !uuid.test(data.ownerId)) {
        setStatus("unavailable");
        return;
      }
      setAssigneeId(data.ownerId.toLowerCase());
    } catch {
      if (turn === generation.current) setStatus("unavailable");
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  function prepare() {
    if (flight.current || pending) return;
    if (!uuid.test(assigneeId)) {
      setStatus("invalid");
      return;
    }
    if (!globalThis.crypto?.randomUUID) {
      setStatus("noKey");
      return;
    }
    generation.current++;
    setStatus(null);
    setLinks([]);
    setCursor(null);
    setLinksState("idle");
    setPending({
      assigneeId,
      baseVersion,
      requestKey: globalThis.crypto.randomUUID(),
    });
  }
  async function transmit() {
    if (!pending || flight.current) return;
    flight.current = true;
    setBusy(true);
    setStatus(null);
    const turn = generation.current;
    try {
      const response = await session.write(
        `/api/v1/appointments/${appointmentId}/assign`,
        pending,
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 200) {
        const data = await response.json();
        if (turn !== generation.current) return;
        if (
          !Number.isInteger(data.version) ||
          data.version !== pending.baseVersion + 1
        ) {
          setStatus("uncertain");
          return;
        }
        setPending(null);
        setStatus("success");
        onChanged();
        return;
      }
      if (response.status === 400) {
        setPending(null);
        setStatus("invalid");
        return;
      }
      if (response.status === 404 || response.status === 403) {
        setPending(null);
        setStatus("denied");
        return;
      }
      if (response.status === 409 || response.status === 412) {
        setPending(null);
        setStatus("conflict");
        return;
      }
      setStatus(response.status === 503 ? "unavailable" : "uncertain");
    } catch {
      if (turn === generation.current) setStatus("uncertain");
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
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
        {t.assign}
      </Text>
      <Text style={themed.text}>{t.description}</Text>
      {status && (
        <Text
          style={themed.text}
          accessibilityRole={status === "success" ? "text" : "alert"}
          accessibilityLiveRegion="polite"
        >
          {t[status]}
        </Text>
      )}
      {!pending && status !== "success" && (
        <>
          {button(t.selectSelf, () => void selectSelf())}
          {button(t.links, () => void load())}
          {linksState === "loading" && (
            <Text style={themed.text} accessibilityLiveRegion="polite">
              {t.loading}
            </Text>
          )}
          {linksState === "error" && (
            <Text style={themed.text} accessibilityRole="alert">
              {t.linkError}
            </Text>
          )}
          {linksState === "ready" && links.length === 0 && !cursor && (
            <Text style={themed.text}>{t.noLinks}</Text>
          )}
          {linksState === "ready" &&
            links.map((link) => (
              <View key={link.id}>
                <Text style={themed.text} selectable>
                  {link.assistantId}
                </Text>
                {button(t.select, () => setAssigneeId(link.assistantId))}
              </View>
            ))}
          {cursor &&
            linksState === "ready" &&
            button(t.more, () => void load(cursor))}
          <Text style={themed.text}>{t.id}</Text>
          <TextInput
            placeholderTextColor={palette.muted}
            accessibilityLabel={t.id}
            autoCapitalize="none"
            editable={!busy}
            value={assigneeId}
            onChangeText={setAssigneeId}
            style={[themed.input, styles.input]}
          />
          {button(t.assign, prepare)}
        </>
      )}
      {pending && !status && (
        <>
          <Text style={themed.text}>{t.warning}</Text>
          <Text style={themed.text} selectable>
            {pending.assigneeId}
          </Text>
          {button(t.confirm, () => void transmit())}
          {button(t.back, () => setPending(null))}
        </>
      )}
      {pending &&
        (status === "uncertain" || status === "unavailable") &&
        button(t.retry, () => void transmit())}
      {button(t.close, onClose, Boolean(pending && status !== null))}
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
    input: {
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 6,
      minHeight: 48,
      paddingHorizontal: 12,
      color: palette.text,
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
