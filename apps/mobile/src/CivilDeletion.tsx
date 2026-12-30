import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
export function CivilDeletion({
  locale,
  session,
  id,
  version,
  operation,
  onUnauthorized,
  onChanged,
  onPendingChange,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  id: string;
  version: number;
  operation: "delete" | "restore";
  onUnauthorized(): void;
  onChanged(): void;
  onPendingChange?(pending: boolean): void;
}) {
  const { themed } = useNativeTheme();
  const es = locale === "es-MX";
  const [confirming, setConfirming] = useState(false);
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
  async function send(body: Record<string, unknown>) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await session.write(
        `/api/v1/appointments/civil/${encodeURIComponent(id)}/${operation}`,
        body,
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.ok) {
        const data = await response.json();
        if (turn !== generation.current) return;
        if (!Number.isInteger(data.version) || data.version !== version + 1)
          throw Error();
        setPending(null);
        onPendingChange?.(false);
        setConfirming(false);
        onChanged();
        return;
      }
      if ([400, 404, 409, 412].includes(response.status)) {
        setPending(null);
        onPendingChange?.(false);
        setConfirming(false);
        setMessage(
          es
            ? "La cita cambió o la solicitud no es válida. Actualiza la lista."
            : "The appointment changed or the request is invalid. Refresh the list.",
        );
        return;
      }
      setMessage(
        es
          ? "Resultado no confirmado o acción no disponible. Reintenta la misma solicitud."
          : "Result not confirmed or action unavailable. Retry the same request.",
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
  function confirm() {
    if (!globalThis.crypto?.randomUUID) {
      setMessage(
        es ? "No hay clave segura disponible." : "A secure key is unavailable.",
      );
      return;
    }
    const body = {
      requestKey: globalThis.crypto.randomUUID(),
      baseVersion: version,
      confirmed: true,
    };
    setPending(body);
    onPendingChange?.(true);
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
  return (
    <View>
      {message ? (
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
      {!confirming &&
        !pending &&
        button(
          operation === "delete"
            ? es
              ? "Eliminar"
              : "Delete"
            : es
              ? "Restaurar"
              : "Restore",
          () => setConfirming(true),
        )}
      {confirming && !pending && (
        <>
          <Text style={themed.text}>
            {es
              ? "Solo citas futuras. Al eliminar una cita compartida, los asistentes perderán acceso y, si se restaura, será privada. La recuperación dentro de 90 días puede bloquearse por posibles cruces; no hay purga automática."
              : "Future appointments only. Deleting a shared appointment removes assistant access and, if restored, it will be private. Restoration within 90 days may be blocked by possible conflicts; no automatic purge occurs."}
          </Text>
          {button(es ? "Confirmar" : "Confirm", confirm)}
          {button(es ? "Volver" : "Back", () => setConfirming(false))}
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
