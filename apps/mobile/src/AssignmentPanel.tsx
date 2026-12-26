import { useNativeTheme, makeNativeStyles } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { acknowledgmentMessages } from "./acknowledgment-messages";
import type { Locale } from "./strings";
import type { createMobileSession } from "./session/mobile-session";

type Item = {
  id: string;
  assigneeId: string;
  acknowledgment: "pending" | "acknowledged" | "unavailable";
  acknowledgedAt: string | null;
  completedAt: string | null;
};
type Pending = {
  id: string;
  revision: number;
  action: "acknowledge" | "complete" | "remove";
  appointmentId?: string;
  assigneeId?: string;
  requestKey?: string;
};
type Notice =
  | "success"
  | "conflict"
  | "uncertain"
  | "blocked"
  | "completionUncertain"
  | "completionBlocked"
  | "ownComplete"
  | "allComplete"
  | "removeBlocked"
  | "removeUncertain"
  | "removeSuccess"
  | "noKey"
  | null;
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function AssignmentPanel({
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
  const { scheme, themed, palette } = useNativeTheme();
  const styles = stylesByScheme[scheme];
  const t = acknowledgmentMessages[locale];
  const [appointmentId, setAppointmentId] = useState("");
  const [scope, setScope] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [revision, setRevision] = useState<number | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [notice, setNotice] = useState<Notice>(null);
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
  async function load(id: string, next?: string, afterRemoval = false) {
    if (!uuid.test(id) || (pending && !afterRemoval)) {
      if (!uuid.test(id)) setState("error");
      return;
    }
    const turn = ++generation.current;
    const oldRevision = revision;
    setState("loading");
    if (!afterRemoval) setNotice(null);
    if (!next) {
      setItems([]);
      setCursor(null);
      setRevision(null);
      setScope(id);
    }
    try {
      const response = await session.read(
        next
          ? `/api/v1/appointments/${id}/assignments/page/${next}`
          : `/api/v1/appointments/${id}/assignments`,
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
        setRevision(null);
        setState("error");
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Number.isInteger(data.revision) ||
        data.revision < 1 ||
        !Array.isArray(data.items) ||
        !data.items.every(
          (item: Item) =>
            typeof item?.id === "string" &&
            uuid.test(item.id) &&
            typeof item.assigneeId === "string" &&
            uuid.test(item.assigneeId) &&
            ["pending", "acknowledged", "unavailable"].includes(
              item.acknowledgment,
            ) &&
            (item.acknowledgedAt === null ||
              typeof item.acknowledgedAt === "string") &&
            (item.completedAt === null || typeof item.completedAt === "string"),
        ) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
        ) ||
        (next && oldRevision !== data.revision)
      ) {
        setItems([]);
        setCursor(null);
        setRevision(null);
        setState("error");
        return;
      }
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
      setRevision(data.revision);
      setScope(id);
      setState("ready");
    } catch {
      if (turn === generation.current) {
        setItems([]);
        setCursor(null);
        setRevision(null);
        setState("error");
      }
    }
  }
  function prepareRemoval(item: Item) {
    if (flight.current || pending || revision === null || !uuid.test(scope))
      return;
    if (!globalThis.crypto?.randomUUID) {
      setNotice("noKey");
      return;
    }
    setNotice(null);
    setPending({
      id: item.id,
      assigneeId: item.assigneeId,
      appointmentId: scope,
      revision,
      action: "remove",
      requestKey: globalThis.crypto.randomUUID(),
    });
  }
  async function acknowledge(operation: Pending) {
    if (flight.current) return;
    if (
      operation.action === "remove" &&
      (!operation.appointmentId ||
        !uuid.test(operation.appointmentId) ||
        !operation.requestKey ||
        !uuid.test(operation.requestKey))
    ) {
      setPending(null);
      setNotice("conflict");
      return;
    }
    flight.current = true;
    setBusy(true);
    setNotice(null);
    const turn = generation.current;
    try {
      const path =
        operation.action === "remove"
          ? `/api/v1/appointments/${operation.appointmentId}/assignments/${operation.id}/remove`
          : `/api/v1/assignments/${operation.id}/${operation.action}`;
      const body =
        operation.action === "remove"
          ? {
              requestKey: operation.requestKey,
              baseVersion: operation.revision,
              confirmed: true,
            }
          : operation.action === "complete"
            ? { revision: operation.revision, confirmed: true }
            : { revision: operation.revision };
      const response = await session.write(path, body);
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        setItems([]);
        onUnauthorized();
        return;
      }
      if (response.status === 200) {
        const data = await response.json();
        if (turn !== generation.current) return;
        if (operation.action === "remove") {
          if (
            !operation.appointmentId ||
            !Number.isInteger(data.version) ||
            data.version !== operation.revision + 1
          ) {
            setNotice("removeUncertain");
            return;
          }
          setPending(null);
          setItems([]);
          setCursor(null);
          setRevision(null);
          setState("idle");
          setNotice("removeSuccess");
          onChanged();
          setBusy(false);
          await load(operation.appointmentId, undefined, true);
          return;
        }
        if (
          data.revision !== operation.revision ||
          (operation.action === "acknowledge"
            ? typeof data.acknowledgedAt !== "string"
            : typeof data.completedAt !== "string" ||
              typeof data.appointmentCompleted !== "boolean")
        ) {
          setNotice(
            operation.action === "complete"
              ? "completionUncertain"
              : "uncertain",
          );
          return;
        }
        setPending(null);
        setItems([]);
        setCursor(null);
        setRevision(null);
        setState("idle");
        setNotice(
          operation.action === "acknowledge"
            ? "success"
            : data.appointmentCompleted
              ? "allComplete"
              : "ownComplete",
        );
        return;
      }
      if ([400, 404, 409, 412].includes(response.status)) {
        setPending(null);
        setItems([]);
        setCursor(null);
        setRevision(null);
        setState("idle");
        setNotice("conflict");
        return;
      }
      setNotice(
        operation.action === "remove"
          ? response.status === 503
            ? "removeBlocked"
            : "removeUncertain"
          : operation.action === "complete"
            ? response.status === 503
              ? "completionBlocked"
              : "completionUncertain"
            : response.status === 503
              ? "blocked"
              : "uncertain",
      );
    } catch {
      if (turn === generation.current)
        setNotice(
          operation.action === "remove"
            ? "removeUncertain"
            : operation.action === "complete"
              ? "completionUncertain"
              : "uncertain",
        );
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
        {t.title}
      </Text>
      <Text style={themed.text}>{t.warning}</Text>
      <Text style={themed.text}>{t.appointment}</Text>
      <TextInput
        placeholderTextColor={palette.muted}
        accessibilityLabel={t.appointment}
        autoCapitalize="none"
        editable={!pending && !busy}
        value={appointmentId}
        onChangeText={setAppointmentId}
        style={[themed.input, styles.input]}
      />
      {button(t.load, () => void load(appointmentId), Boolean(pending))}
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
      {revision !== null && (
        <Text style={themed.text}>
          {t.revision}: {revision}
        </Text>
      )}
      {notice && (
        <Text
          style={themed.text}
          accessibilityRole={
            notice === "success" ||
            notice === "ownComplete" ||
            notice === "allComplete" ||
            notice === "removeSuccess"
              ? "text"
              : "alert"
          }
          accessibilityLiveRegion="polite"
        >
          {t[notice]}
        </Text>
      )}
      {state === "ready" &&
        items.map((item) => (
          <View key={item.id} style={styles.item}>
            <Text style={themed.text} selectable>
              {t.person}: {item.assigneeId}
            </Text>
            <Text style={themed.text}>
              {t[item.acknowledgment]}
              {item.completedAt ? ` · ${t.completed}` : ""}
            </Text>
            {item.acknowledgment === "pending" &&
              revision !== null &&
              button(
                t.acknowledge,
                () =>
                  setPending({ id: item.id, revision, action: "acknowledge" }),
                Boolean(pending),
              )}
            {item.acknowledgment === "acknowledged" &&
              !item.completedAt &&
              revision !== null &&
              button(
                t.completeOwn,
                () => setPending({ id: item.id, revision, action: "complete" }),
                Boolean(pending),
              )}
            {!item.completedAt &&
              revision !== null &&
              button(t.remove, () => prepareRemoval(item), Boolean(pending))}
          </View>
        ))}
      {cursor &&
        state === "ready" &&
        button(t.more, () => void load(scope, cursor), Boolean(pending))}
      {pending && !notice && (
        <View>
          <Text style={themed.text}>
            {pending.action === "remove"
              ? t.removeWarning
              : pending.action === "complete"
                ? t.completeWarning
                : t.warning}
            {pending.action === "remove" && (
              <Text selectable> {pending.assigneeId}</Text>
            )}
          </Text>
          {button(
            pending.action === "remove"
              ? t.confirmRemove
              : pending.action === "complete"
                ? t.confirmComplete
                : t.confirm,
            () => void acknowledge(pending),
          )}
          {button(t.back, () => setPending(null))}
        </View>
      )}
      {pending &&
        (notice === "uncertain" ||
          notice === "blocked" ||
          notice === "completionUncertain" ||
          notice === "completionBlocked" ||
          notice === "removeBlocked" ||
          notice === "removeUncertain") &&
        button(t.retryAction, () => void acknowledge(pending))}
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
    item: {
      borderTopWidth: 1,
      borderColor: palette.divider,
      paddingTop: 12,
      gap: 6,
    },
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
