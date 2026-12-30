import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
type Appointment = {
  id: string;
  version: number;
  type: "DATE_ONLY" | "ALL_DAY";
  startDate: string;
  endDate?: string;
  busy?: boolean;
};
export function CivilDates({
  locale,
  session,
  appointment,
  onUnauthorized,
  onChanged,
  onPendingChange,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  appointment: Appointment;
  onUnauthorized(): void;
  onChanged(): void;
  onPendingChange?(pending: boolean): void;
}) {
  const { themed, palette } = useNativeTheme();
  const es = locale === "es-MX";
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<Appointment["type"]>(appointment.type);
  const [start, setStart] = useState(appointment.startDate);
  const [end, setEnd] = useState(appointment.endDate ?? "");
  const [occupied, setOccupied] = useState(appointment.busy ?? true);
  const [pending, setPending] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const flight = useRef(false),
    generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function send(body: Record<string, unknown>) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await session.write(
        `/api/v1/appointments/civil/${encodeURIComponent(appointment.id)}/dates`,
        body,
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.ok) {
        const result = await response.json();
        if (turn !== generation.current) return;
        if (result.version !== Number(body.baseVersion) + 1) throw Error();
        setPending(null);
        onPendingChange?.(false);
        setOpen(false);
        onChanged();
        return;
      }
      if ([400, 404, 409, 412].includes(response.status)) {
        setPending(null);
        onPendingChange?.(false);
        setOpen(false);
        setMessage(
          es
            ? "La cita cambió o los datos no son válidos; vuelve a consultar."
            : "The appointment changed or the details are invalid; reload it.",
        );
        return;
      }
      setMessage(
        es
          ? "Cambio no confirmado o no disponible por fechas, cruces o protección. Reintenta la misma solicitud."
          : "Change unconfirmed or unavailable due to dates, conflicts or protection. Retry the same request.",
      );
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "Resultado no confirmado; reintenta."
            : "Result unconfirmed; retry.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  function submit() {
    if (
      flight.current ||
      pending ||
      !globalThis.crypto?.randomUUID ||
      !start ||
      (type === "ALL_DAY" && (!end || end <= start))
    ) {
      setMessage(es ? "Revisa las fechas." : "Check the dates.");
      return;
    }
    const body = {
      requestKey: globalThis.crypto.randomUUID(),
      baseVersion: appointment.version,
      confirmed: true,
      type,
      startDate: start,
      ...(type === "ALL_DAY" ? { endDate: end, busy: occupied } : {}),
    };
    setPending(body);
    onPendingChange?.(true);
    void send(body);
  }
  const button = (label: string, action: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy || disabled }}
      disabled={busy || disabled}
      onPress={action}
      style={[themed.outline, { padding: 10, borderWidth: 1 }]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 8 }}>
      {button(
        es ? "Cambiar fechas" : "Change dates",
        () => {
          setType(appointment.type);
          setStart(appointment.startDate);
          setEnd(appointment.endDate ?? "");
          setOccupied(appointment.busy ?? true);
          setOpen(!open);
        },
        !!pending,
      )}
      {message ? (
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
      {open && !pending && (
        <>
          <Text style={themed.text}>
            {es
              ? "Solo fechas futuras. Posibles cruces pueden impedir el cambio; escribe AAAA-MM-DD y usa final exclusivo."
              : "Future dates only. Possible conflicts may prevent the change; enter YYYY-MM-DD and use an exclusive end."}
          </Text>
          <Text style={themed.text}>
            {es ? "Tipo de cita" : "Appointment type"}
          </Text>
          {button(
            (type === "DATE_ONLY" ? "✓ " : "") +
              (es ? "Solo fecha" : "Date only"),
            () => setType("DATE_ONLY"),
          )}
          {button(
            (type === "ALL_DAY" ? "✓ " : "") + (es ? "Todo el día" : "All day"),
            () => setType("ALL_DAY"),
          )}
          <Text style={themed.text}>
            {es
              ? "El tipo se cambia solo por tu selección; para todo el día se requiere fecha final exclusiva."
              : "The type changes only by your selection; all-day requires an exclusive end date."}
          </Text>
          <Text style={themed.text}>{es ? "Inicio" : "Start"}</Text>
          <TextInput
            placeholderTextColor={palette.muted}
            accessibilityLabel={es ? "Inicio" : "Start"}
            editable={!busy}
            value={start}
            onChangeText={setStart}
            style={[themed.input, { borderWidth: 1, padding: 8 }]}
          />
          {type === "ALL_DAY" && (
            <>
              <Text style={themed.text}>
                {es ? "Final exclusivo" : "Exclusive end"}
              </Text>
              <TextInput
                placeholderTextColor={palette.muted}
                accessibilityLabel={es ? "Final exclusivo" : "Exclusive end"}
                editable={!busy}
                value={end}
                onChangeText={setEnd}
                style={[themed.input, { borderWidth: 1, padding: 8 }]}
              />
              {button((occupied ? "✓ " : "") + (es ? "Ocupado" : "Busy"), () =>
                setOccupied(!occupied),
              )}
            </>
          )}
          {button(es ? "Confirmar cambio" : "Confirm change", submit)}
        </>
      )}
      {pending &&
        button(
          es ? "Reintentar la misma solicitud" : "Retry the same request",
          () => void send(pending),
        )}
    </View>
  );
}
