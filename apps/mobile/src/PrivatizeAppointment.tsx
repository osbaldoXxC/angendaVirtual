import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { Locale } from "./strings";
import type { createMobileSession } from "./session/mobile-session";
type Preview = {
  version: number;
  impactToken: string;
  removedAssignments: { id: string; assigneeId: string }[];
};
type Pending = {
  requestKey: string;
  baseVersion: number;
  impactToken: string;
  confirmed: true;
};
const copy = {
  "es-MX": {
    title: "Hacer privada",
    loading: "Cargando impacto…",
    impact:
      "Estas asignaciones se retirarán y sus recordatorios pendientes se cancelarán:",
    none: "No se retirarán asignaciones de asistentes.",
    history: "Los vínculos y el historial se conservarán.",
    confirm: "Confirmar y hacer privada",
    close: "Cerrar",
    review: "Revisar impacto nuevamente",
    retry: "Reintentar la misma solicitud",
    conflict:
      "La cita o su impacto cambió. Revisa el impacto actualizado antes de confirmar.",
    error: "No se pudo cargar el impacto. Inténtalo de nuevo.",
    denied: "La cita ya no está disponible.",
    unavailable:
      "No se puede completar ahora. Puedes reintentar la misma solicitud.",
    uncertain:
      "No se pudo confirmar el resultado. Reintenta la misma solicitud antes de continuar.",
    noKey: "No se puede generar una clave segura para la solicitud.",
  },
  "en-US": {
    title: "Make private",
    loading: "Loading impact…",
    impact:
      "These assignments will be removed and their pending reminders cancelled:",
    none: "No assistant assignments will be removed.",
    history: "Links and history will be preserved.",
    confirm: "Confirm and make private",
    close: "Close",
    review: "Review impact again",
    retry: "Retry the same request",
    conflict:
      "The appointment or its impact changed. Review the updated impact before confirming.",
    error: "Could not load the impact. Try again.",
    denied: "The appointment is no longer available.",
    unavailable:
      "This cannot be completed now. You can retry the same request.",
    uncertain:
      "The result could not be confirmed. Retry the same request before continuing.",
    noKey: "A secure request key could not be generated.",
  },
};
export function PrivatizeAppointment({
  locale,
  session,
  appointmentId,
  onUnauthorized,
  onChanged,
  onClose,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  appointmentId: string;
  onUnauthorized(): void;
  onChanged(): void;
  onClose(): void;
}) {
  const { themed } = useNativeTheme();
  const t = copy[locale];
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [status, setStatus] = useState<
    | "loading"
    | "error"
    | "conflict"
    | "denied"
    | "unavailable"
    | "uncertain"
    | "noKey"
    | null
  >("loading");
  const [busy, setBusy] = useState(false);
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(() => {
    void load();
    return () => {
      generation.current++;
    };
  }, [appointmentId]);
  async function load() {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setPreview(null);
    setStatus("loading");
    const turn = ++generation.current;
    try {
      const response = await session.read(
        `/api/v1/appointments/${appointmentId}/privatization-preview`,
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 404) {
        setStatus("denied");
        return;
      }
      if (!response.ok) {
        setStatus(response.status === 409 ? "conflict" : "error");
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Number.isInteger(data.version) ||
        data.version < 1 ||
        typeof data.impactToken !== "string" ||
        !/^[a-f0-9]{64}$/.test(data.impactToken) ||
        !Array.isArray(data.removedAssignments) ||
        !data.removedAssignments.every(
          (item: { id: unknown; assigneeId: unknown }) =>
            typeof item.id === "string" && typeof item.assigneeId === "string",
        )
      ) {
        setStatus("error");
        return;
      }
      setPreview(data);
      setStatus(null);
    } catch {
      if (turn === generation.current) setStatus("error");
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  function confirm() {
    if (!preview || flight.current || pending) return;
    if (!globalThis.crypto?.randomUUID) {
      setStatus("noKey");
      return;
    }
    const request: Pending = {
      requestKey: globalThis.crypto.randomUUID(),
      baseVersion: preview.version,
      impactToken: preview.impactToken,
      confirmed: true,
    };
    setPending(request);
    void transmit(request);
  }
  async function transmit(request: Pending) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setStatus(null);
    const turn = generation.current;
    try {
      const response = await session.write(
        `/api/v1/appointments/${appointmentId}/privatize`,
        request,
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
          data.version !== request.baseVersion + 1
        ) {
          setStatus("uncertain");
          return;
        }
        onChanged();
        return;
      }
      if (response.status === 409 || response.status === 412) {
        setPending(null);
        setPreview(null);
        setStatus("conflict");
        return;
      }
      if (
        response.status === 400 ||
        response.status === 403 ||
        response.status === 404
      ) {
        setPending(null);
        setPreview(null);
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
          borderRadius: 6,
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
        {t.title}
      </Text>
      {status && (
        <Text
          style={themed.text}
          accessibilityRole={status === "loading" ? "text" : "alert"}
          accessibilityLiveRegion="polite"
        >
          {t[status]}
        </Text>
      )}
      {preview && (
        <>
          <Text style={themed.text}>
            {preview.removedAssignments.length ? t.impact : t.none}
          </Text>
          {preview.removedAssignments.map((item) => (
            <Text style={themed.text} selectable key={item.id}>
              {item.assigneeId}
            </Text>
          ))}
          <Text style={themed.text}>{t.history}</Text>
          {!pending && button(t.confirm, confirm)}
        </>
      )}
      {!pending &&
        (status === "error" || status === "conflict") &&
        button(t.review, () => void load())}
      {pending &&
        (status === "uncertain" || status === "unavailable") &&
        button(t.retry, () => void transmit(pending))}
      {button(t.close, onClose, !!pending)}
    </View>
  );
}
