import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
type Detail = {
  id: string;
  address: string | null;
  modality: string;
  customModalityName?: string | null;
  meetingLink?: string | null;
  phoneNumber?: string | null;
  priority: string;
  version: number;
};
export function SharedCivilDetail({
  locale,
  session,
  ownerId,
  appointmentId,
  onUnauthorized,
  onScopeLost,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  ownerId: string;
  appointmentId: string;
  onUnauthorized(): void;
  onScopeLost(): void;
}) {
  const { themed } = useNativeTheme();
  const es = locale === "es-MX";
  const [detail, setDetail] = useState<Detail | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const flight = useRef(false),
    generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function load() {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    setDetail(null);
    const turn = generation.current;
    try {
      const response = await session.read(
        `/api/v1/shared-agendas/${encodeURIComponent(ownerId)}/civil/item/${encodeURIComponent(appointmentId)}`,
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 404) {
        onScopeLost();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        data.id !== appointmentId ||
        !(data.address === null || typeof data.address === "string") ||
        !(data.meetingLink === null || typeof data.meetingLink === "string") ||
        !(data.phoneNumber === null || typeof data.phoneNumber === "string") ||
        typeof data.modality !== "string" ||
        typeof data.priority !== "string" ||
        !Number.isInteger(data.version)
      )
        throw Error();
      setDetail(data);
    } catch {
      if (turn === generation.current) setError(true);
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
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
      {button(es ? "Consultar detalles" : "Load details", () => void load())}
      {error && (
        <Text style={themed.text} accessibilityRole="alert">
          {es
            ? "No se pudieron cargar los detalles."
            : "Could not load details."}
        </Text>
      )}
      {detail && (
        <>
          <Text style={themed.text}>
            {es ? "Modalidad" : "Modality"}:{" "}
            {detail.customModalityName ?? detail.modality} ·{" "}
            {es ? "Prioridad" : "Priority"}: {detail.priority}
            {detail.address ? ` · ${detail.address}` : ""}
            {detail.meetingLink
              ? ` · ${es ? "Enlace de reunión" : "Meeting link"}: ${detail.meetingLink}`
              : ""}
            {detail.phoneNumber
              ? ` · ${es ? "Teléfono" : "Phone number"}: ${detail.phoneNumber}`
              : ""}{" "}
            · {es ? "Revisión" : "Revision"}: {detail.version}
          </Text>
          {button(es ? "Cerrar" : "Close", () => setDetail(null))}
        </>
      )}
    </View>
  );
}
