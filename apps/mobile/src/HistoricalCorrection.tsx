import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
type Appointment = {
  id: string;
  version: number;
  title: string;
  reason: string;
  place: string;
};
export function HistoricalCorrection({
  locale,
  session,
  appointment,
  civil = false,
  onUnauthorized,
  onChanged,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  appointment: Appointment;
  civil?: boolean;
  onUnauthorized(): void;
  onChanged(): void;
}) {
  const { themed, palette } = useNativeTheme();
  const es = locale === "es-MX";
  const [revision, setRevision] = useState<number | null>(null);
  const [baseVersion, setBaseVersion] = useState<number | null>(null);
  const [title, setTitle] = useState(appointment.title);
  const [reason, setReason] = useState(appointment.reason);
  const [place, setPlace] = useState(appointment.place);
  const [justification, setJustification] = useState("");
  const [pending, setPending] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  const path = `/api/v1/appointments/${civil ? "civil/" : ""}${encodeURIComponent(appointment.id)}/historical-corrections`;
  async function load() {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await session.read(path);
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Number.isInteger(data.historicalRevision) ||
        data.historicalRevision < 0 ||
        !Number.isInteger(data.version) ||
        typeof data.title !== "string" ||
        typeof data.reason !== "string" ||
        typeof data.place !== "string"
      )
        throw Error();
      setRevision(data.historicalRevision);
      setBaseVersion(data.version);
      setTitle(data.title);
      setReason(data.reason);
      setPlace(data.place);
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "No se pudo preparar la corrección."
            : "Could not prepare the correction.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function send(body: Record<string, unknown>) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await session.write(path, body);
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.ok) {
        setPending(null);
        setRevision(null);
        setMessage(es ? "Corrección guardada." : "Correction saved.");
        onChanged();
        return;
      }
      if ([400, 404, 409, 412].includes(response.status)) {
        setPending(null);
        setRevision(null);
        setMessage(
          es
            ? "La cita cambió o la corrección no es válida. Vuelve a cargarla."
            : "The appointment changed or the correction is invalid. Reload it.",
        );
        return;
      }
      setMessage(
        es
          ? "Resultado no confirmado. Reintenta la misma solicitud."
          : "Result not confirmed. Retry the same request.",
      );
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "Resultado no confirmado. Reintenta la misma solicitud."
            : "Result not confirmed. Retry the same request.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  function submit() {
    if (
      revision === null ||
      baseVersion === null ||
      pending ||
      !globalThis.crypto?.randomUUID ||
      !title.trim() ||
      !reason.trim() ||
      !place.trim() ||
      !justification.trim()
    ) {
      setMessage(
        es
          ? "Completa los campos y el motivo de la corrección."
          : "Complete the fields and correction reason.",
      );
      return;
    }
    const body = {
      requestKey: globalThis.crypto.randomUUID(),
      baseVersion,
      baseHistoricalRevision: revision,
      title,
      reason,
      place,
      justification,
      confirmed: true,
    };
    setPending(body);
    void send(body);
  }
  const button = (label: string, action: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy }}
      disabled={busy}
      onPress={action}
      style={[themed.outline, { padding: 10, borderWidth: 1 }]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  const input = (
    label: string,
    value: string,
    change: (value: string) => void,
  ) => (
    <View>
      <Text style={themed.text}>{label}</Text>
      <TextInput
        placeholderTextColor={palette.muted}
        accessibilityLabel={label}
        editable={!busy && !pending}
        maxLength={4096}
        value={value}
        onChangeText={change}
        style={[themed.input, { borderWidth: 1, padding: 8 }]}
      />
    </View>
  );
  return (
    <View style={{ gap: 8 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es
          ? "Corregir cita pasada o realizada"
          : "Correct past or completed appointment"}
      </Text>
      <Text style={themed.text}>
        {es
          ? "La corrección conserva el estado y los acuses; no reactiva recordatorios. El servidor comprueba la fecha."
          : "The correction preserves the status and acknowledgments; it does not reactivate reminders. The server checks the date."}
      </Text>
      {message ? (
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
      {revision === null &&
        button(
          es ? "Preparar corrección" : "Prepare correction",
          () => void load(),
        )}
      {revision !== null && (
        <>
          {input(es ? "Título" : "Title", title, setTitle)}
          {input(es ? "Motivo" : "Reason", reason, setReason)}
          {input(es ? "Lugar" : "Place", place, setPlace)}
          {input(
            es ? "Justificación de la corrección" : "Correction justification",
            justification,
            setJustification,
          )}
          {!pending &&
            button(es ? "Confirmar corrección" : "Confirm correction", submit)}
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
