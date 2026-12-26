import { useNativeTheme } from "./native-theme";
import { ActionButton } from "./ui-primitives";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";

/** Only the current assignee can acknowledge; the server revalidates access and revision. */
export function SharedAcknowledge({
  locale,
  assignmentId,
  revision,
  session,
  onUnauthorized,
  onScopeLost,
  onPendingChange,
  onAcknowledged,
}: {
  locale: Locale;
  assignmentId: string;
  revision: number;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
  onScopeLost(): void;
  onPendingChange(value: boolean): void;
  onAcknowledged(): void;
}) {
  const { scheme, themed } = useNativeTheme();
  const es = locale === "es-MX",
    turn = useRef(0),
    flight = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(
    () => () => {
      turn.current++;
    },
    [],
  );
  async function send() {
    if (flight.current) return;
    flight.current = true;
    setPending(true);
    onPendingChange(true);
    setBusy(true);
    setMessage("");
    const current = turn.current;
    try {
      const response = await session.write(
        `/api/v1/assignments/${encodeURIComponent(assignmentId)}/acknowledge`,
        { revision },
      );
      if (current !== turn.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if ([400, 404, 409, 412].includes(response.status)) {
        setPending(false);
        onPendingChange(false);
        onScopeLost();
        return;
      }
      if (!response.ok) {
        setMessage(
          es
            ? "Acuse no confirmado o servicio no disponible. Reintenta."
            : "Acknowledgment unconfirmed or unavailable. Retry.",
        );
        return;
      }
      const data = await response.json();
      if (current !== turn.current) return;
      if (
        data.revision !== revision ||
        typeof data.acknowledgedAt !== "string" ||
        !Number.isFinite(Date.parse(data.acknowledgedAt))
      )
        throw Error();
      setPending(false);
      onPendingChange(false);
      setConfirming(false);
      onAcknowledged();
    } catch {
      if (current === turn.current)
        setMessage(
          es
            ? "Resultado no confirmado. Reintenta el mismo acuse."
            : "Result unconfirmed. Retry the same acknowledgment.",
        );
    } finally {
      flight.current = false;
      if (current === turn.current) setBusy(false);
    }
  }
  const button = (label: string, action: () => void) => (
    <ActionButton
      scheme={scheme}
      label={label}
      disabled={busy}
      onPress={action}
    />
  );
  return (
    <View>
      {!confirming &&
        !pending &&
        button(es ? "Acusar asignación" : "Acknowledge assignment", () =>
          setConfirming(true),
        )}
      {confirming && !pending && (
        <>
          <Text style={themed.text}>
            {es
              ? "Confirmas haber revisado esta revisión de la cita."
              : "Confirm you reviewed this appointment revision."}
          </Text>
          {button(
            es ? "Confirmar acuse" : "Confirm acknowledgment",
            () => void send(),
          )}
          {button(es ? "Volver" : "Back", () => setConfirming(false))}
        </>
      )}
      {message ? (
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
      {pending &&
        button(
          es ? "Reintentar el mismo acuse" : "Retry the same acknowledgment",
          () => void send(),
        )}
    </View>
  );
}
