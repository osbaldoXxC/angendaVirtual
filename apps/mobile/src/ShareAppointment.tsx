import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";

type RequestBody = { requestKey: string; baseVersion: number; confirmed: true };
export function ShareAppointment({
  locale,
  session,
  appointmentId,
  version,
  onClose,
  onUnauthorized,
  onChanged,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  appointmentId: string;
  version: number;
  onClose(): void;
  onUnauthorized(): void;
  onChanged(): void;
}) {
  const { themed } = useNativeTheme();
  const es = locale === "es-MX";
  const [pending, setPending] = useState<RequestBody | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<
    "conflict" | "denied" | "uncertain" | "unavailable" | "noKey" | null
  >(null);
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function send(body: RequestBody) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setStatus(null);
    const turn = generation.current;
    try {
      const response = await session.write(
        `/api/v1/appointments/${appointmentId}/share`,
        body,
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
          data.version !== body.baseVersion + 1
        ) {
          setStatus("uncertain");
          return;
        }
        onChanged();
        return;
      }
      if (response.status === 409 || response.status === 412) {
        setPending(null);
        setStatus("conflict");
        return;
      }
      if ([400, 403, 404].includes(response.status)) {
        setPending(null);
        setStatus("denied");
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
  function confirm() {
    if (
      flight.current ||
      pending ||
      status === "conflict" ||
      status === "denied"
    )
      return;
    if (!globalThis.crypto?.randomUUID) {
      setStatus("noKey");
      return;
    }
    const body: RequestBody = {
      requestKey: globalThis.crypto.randomUUID(),
      baseVersion: version,
      confirmed: true,
    };
    setPending(body);
    void send(body);
  }
  const messages = {
    conflict: es
      ? "La cita cambió o ya no permite esta operación. Cierra y vuelve a consultarla."
      : "The appointment changed or no longer allows this action. Close and look it up again.",
    denied: es
      ? "La cita ya no está disponible para esta operación."
      : "The appointment is no longer available for this action.",
    uncertain: es
      ? "No se pudo confirmar el resultado. Reintenta la misma solicitud."
      : "The result could not be confirmed. Retry the same request.",
    unavailable: es
      ? "El servicio no está disponible. Reintenta la misma solicitud."
      : "The service is unavailable. Retry the same request.",
    noKey: es
      ? "No se puede generar una clave segura."
      : "A secure request key cannot be generated.",
  };
  const button = (label: string, action: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy || disabled }}
      disabled={busy || disabled}
      onPress={action}
      style={[
        themed.outline,
        {
          padding: 12,
          borderWidth: 1,
          opacity: busy || disabled ? 0.6 : 1,
        },
      ]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 10, paddingTop: 12 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Compartir cita" : "Share appointment"}
      </Text>
      <Text style={themed.text}>
        {es
          ? "La cita dejará de ser privada. Esta acción no restaura responsables ni recordatorios anteriores."
          : "The appointment will no longer be private. This action does not restore previous assignees or reminders."}
      </Text>
      {status && (
        <Text style={themed.text} accessibilityRole="alert">
          {messages[status]}
        </Text>
      )}
      {!pending &&
        status !== "conflict" &&
        status !== "denied" &&
        button(es ? "Confirmar y compartir" : "Confirm and share", confirm)}
      {pending &&
        button(
          es ? "Reintentar la misma solicitud" : "Retry the same request",
          () => void send(pending),
        )}
      {button(es ? "Cerrar" : "Close", onClose, !!pending)}
    </View>
  );
}
