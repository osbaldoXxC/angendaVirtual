import { useNativeTheme } from "./native-theme";
import { ActionButton } from "./ui-primitives";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";

/** Only the current assignee can complete; the server revalidates access and revision. */
export function SharedComplete({
  locale,
  assignmentId,
  revision,
  session,
  onUnauthorized,
  onScopeLost,
  onPendingChange,
  onCompleted,
}: {
  locale: Locale;
  assignmentId: string;
  revision: number;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
  onScopeLost(): void;
  onPendingChange(value: boolean): void;
  onCompleted(completedAt: string, appointmentCompleted: boolean): void;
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
        `/api/v1/assignments/${encodeURIComponent(assignmentId)}/complete`,
        { revision, confirmed: true },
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
            ? "Finalización no confirmada o servicio no disponible. Reintenta."
            : "Completion unconfirmed or unavailable. Retry.",
        );
        return;
      }
      const data = await response.json();
      if (current !== turn.current) return;
      if (
        data.revision !== revision ||
        typeof data.completedAt !== "string" ||
        !Number.isFinite(Date.parse(data.completedAt)) ||
        typeof data.appointmentCompleted !== "boolean"
      )
        throw Error();
      setPending(false);
      onPendingChange(false);
      setConfirming(false);
      onCompleted(data.completedAt, data.appointmentCompleted);
    } catch {
      if (current === turn.current)
        setMessage(
          es
            ? "Resultado no confirmado. Reintenta la misma finalización."
            : "Result unconfirmed. Retry the same completion.",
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
        button(es ? "Finalizar mi asignación" : "Complete my assignment", () =>
          setConfirming(true),
        )}
      {confirming && !pending && (
        <>
          <Text style={themed.text}>
            {es
              ? "Confirmas que completaste tu asignación de esta revisión."
              : "Confirm that you completed your assignment for this revision."}
          </Text>
          {button(
            es ? "Confirmar finalización" : "Confirm completion",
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
          es ? "Reintentar la misma finalización" : "Retry the same completion",
          () => void send(),
        )}
    </View>
  );
}
