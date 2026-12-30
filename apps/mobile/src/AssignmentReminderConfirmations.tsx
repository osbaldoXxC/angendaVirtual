import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
type Reminder = { id: string; dueAt: string };
type Item = { assignmentId: string; assigneeId: string; reminders: Reminder[] };
type Pending = {
  assignmentId: string;
  requestKey: string;
  revision: number;
  customOffsetMs: number[];
  mode: "CONFIGURE" | "NONE" | "KEEP";
  observedReminders?: Reminder[];
  confirmed: true;
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function AssignmentReminderConfirmations({
  locale,
  session,
  appointmentId,
  revision,
  onUnauthorized,
  onPendingChange,
  onChanged,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  appointmentId: string;
  revision: number;
  onUnauthorized(): void;
  onPendingChange(value: boolean): void;
  onChanged(): void;
}) {
  const { themed, palette } = useNativeTheme();
  const es = locale === "es-MX",
    flight = useRef(false),
    generation = useRef(0);
  const [items, setItems] = useState<Item[]>([]),
    [minutes, setMinutes] = useState(""),
    [general, setGeneral] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [pending, setPending] = useState<Pending | null>(null),
    [sent, setSent] = useState(false);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function load() {
    if (flight.current || pending) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await session.read(
        `/api/v1/reminders/appointment/${encodeURIComponent(appointmentId)}/pending-assignment-confirmations`,
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        data.revision !== revision ||
        !Array.isArray(data.items) ||
        !data.items.every(
          (x: Item) =>
            uuid.test(x.assignmentId) &&
            uuid.test(x.assigneeId) &&
            Array.isArray(x.reminders) &&
            x.reminders.length <= 20 &&
            x.reminders.every(
              (r) =>
                typeof r.id === "string" &&
                uuid.test(r.id) &&
                typeof r.dueAt === "string" &&
                Number.isFinite(Date.parse(r.dueAt)),
            ),
        )
      )
        throw Error();
      setItems(data.items);
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "No se pudo consultar; vuelve a cargar la cita."
            : "Could not load; reload the appointment.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  function prepare(item: Item, mode: "CONFIGURE" | "NONE" | "KEEP") {
    const parts =
      mode === "CONFIGURE" && minutes.trim()
        ? minutes.split(",").map((s) => s.trim())
        : [];
    if (
      (mode === "CONFIGURE" && !parts.length && !general) ||
      parts.length > 20 ||
      parts.some(
        (x) =>
          !/^[1-9]\d*$/.test(x) ||
          !Number.isSafeInteger(Number(x)) ||
          Number(x) > 525600,
      ) ||
      new Set(parts.map(Number)).size !== parts.length ||
      !globalThis.crypto?.randomUUID
    ) {
      setMessage(
        es
          ? "Revisa los intervalos o confirma el uso de preferencias generales."
          : "Check offsets or confirm the use of general preferences.",
      );
      return;
    }
    setMessage("");
    setSent(false);
    setPending({
      assignmentId: item.assignmentId,
      requestKey: globalThis.crypto.randomUUID(),
      revision,
      customOffsetMs: parts.map((x) => Number(x) * 60000),
      mode,
      ...(mode === "KEEP"
        ? { observedReminders: item.reminders.map((r) => ({ ...r })) }
        : {}),
      confirmed: true,
    });
    onPendingChange(true);
  }
  async function save() {
    if (!pending || flight.current) return;
    flight.current = true;
    setBusy(true);
    setSent(true);
    const turn = generation.current;
    try {
      const response = await session.write(
        "/api/v1/reminders/confirm-assignment",
        pending,
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.ok) {
        const data = await response.json();
        if (turn !== generation.current) return;
        if (
          data.status !==
          (pending.mode === "NONE"
            ? "without-reminders"
            : pending.mode === "KEEP"
              ? "preserved"
              : "scheduled")
        )
          throw Error();
        setItems((old) =>
          old.filter((x) => x.assignmentId !== pending.assignmentId),
        );
        setPending(null);
        onPendingChange(false);
        setMessage(es ? "Selección confirmada." : "Selection confirmed.");
        onChanged();
        return;
      }
      if ([400, 404, 409, 412].includes(response.status)) {
        setPending(null);
        onPendingChange(false);
        setMessage(
          es
            ? "La cita cambió o la configuración no está disponible. Vuelve a consultarla."
            : "The appointment changed or this configuration is unavailable. Reload it.",
        );
        return;
      }
      throw Error();
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "Resultado incierto; reintenta la misma solicitud."
            : "Result uncertain; retry the same request.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  const button = (
    label: string,
    action: () => void,
    disabled = false,
    selected = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy || disabled, selected }}
      disabled={busy || disabled}
      onPress={action}
      style={[themed.outline, { padding: 10, borderWidth: 1 }]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 8 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es
          ? "Recordatorios para nuevos responsables"
          : "Reminders for new assignees"}
      </Text>
      <Text style={themed.text}>
        {es
          ? "Confirma por separado sus preferencias generales y los intervalos adicionales. No activa envíos."
          : "Confirm their general preferences and any additional intervals. Delivery remains disabled."}
      </Text>
      {button(
        es
          ? "Consultar confirmaciones pendientes"
          : "Load pending confirmations",
        () => void load(),
        !!pending,
      )}
      {message ? (
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
      {items.length > 0 && !pending && (
        <>
          <Text style={themed.text}>
            {es
              ? "Minutos adicionales, separados por comas"
              : "Additional minutes, comma-separated"}
          </Text>
          <TextInput
            placeholderTextColor={palette.muted}
            accessibilityLabel={
              es ? "Minutos adicionales" : "Additional minutes"
            }
            value={minutes}
            onChangeText={setMinutes}
            style={[themed.input, { borderWidth: 1, padding: 8 }]}
          />
          {!minutes.trim() &&
            button(
              es
                ? "Usar solo preferencias generales"
                : "Use general preferences only",
              () => setGeneral(!general),
              false,
              general,
            )}
          {items.map((item) => (
            <View key={item.assignmentId}>
              <Text style={themed.text}>{item.assigneeId}</Text>
              {button(es ? "Revisar recordatorios" : "Review reminders", () =>
                prepare(item, "CONFIGURE"),
              )}
              {button(es ? "Sin recordatorios" : "No reminders", () =>
                prepare(item, "NONE"),
              )}
              {item.reminders.length > 0 && (
                <>
                  {item.reminders.map((r) => (
                    <Text style={themed.text} key={r.id}>
                      {new Intl.DateTimeFormat(locale, {
                        dateStyle: "medium",
                        timeStyle: "short",
                        hour12: true,
                      }).format(new Date(r.dueAt))}
                    </Text>
                  ))}
                  {button(
                    es ? "Conservar estos avisos" : "Keep these reminders",
                    () => prepare(item, "KEEP"),
                  )}
                </>
              )}
            </View>
          ))}
        </>
      )}
      {pending && (
        <>
          <Text style={themed.text}>
            {es ? "Confirma la selección para" : "Confirm selection for"}{" "}
            {
              items.find((item) => item.assignmentId === pending.assignmentId)
                ?.assigneeId
            }
            :{" "}
            {pending.mode === "NONE"
              ? es
                ? "sin recordatorios"
                : "no reminders"
              : pending.mode === "KEEP"
                ? es
                  ? "conservar los avisos mostrados"
                  : "keep the displayed reminders"
                : pending.customOffsetMs.length
                  ? pending.customOffsetMs.map((n) => n / 60000).join(", ")
                  : es
                    ? "solo preferencias generales"
                    : "general preferences only"}
          </Text>
          {pending.mode === "KEEP" &&
            pending.observedReminders?.map((r) => (
              <Text style={themed.text} key={r.id}>
                {new Intl.DateTimeFormat(locale, {
                  dateStyle: "medium",
                  timeStyle: "short",
                  hour12: true,
                }).format(new Date(r.dueAt))}
              </Text>
            ))}
          {button(
            sent ? (es ? "Reintentar" : "Retry") : es ? "Confirmar" : "Confirm",
            () => void save(),
          )}
          {!sent &&
            button(es ? "Volver" : "Back", () => {
              setPending(null);
              onPendingChange(false);
            })}
        </>
      )}
    </View>
  );
}
