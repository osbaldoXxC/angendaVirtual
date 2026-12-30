import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type Pending = { challengeId: string; requestKey: string; code: string };

/** Code and retry payload live only in component memory; the server remains the authority. */
export function ApprovalChallenge({
  locale,
  session,
  requestId,
  onUnauthorized,
  onApplied,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  requestId: string;
  onUnauthorized(): void;
  onApplied(): void;
}) {
  const { themed, palette } = useNativeTheme();
  const es = locale === "es-MX",
    live = useRef(true),
    flight = useRef(false);
  const [confirmStart, setConfirmStart] = useState(false),
    [attemptedStart, setAttemptedStart] = useState(false),
    [challengeId, setChallengeId] = useState<string | null>(null);
  const [startKey, setStartKey] = useState<string | null>(null);
  const [code, setCode] = useState(""),
    [pending, setPending] = useState<Pending | null>(null),
    [sent, setSent] = useState(false),
    [resendKey, setResendKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const endpoint = (action: string) =>
    `/api/v1/approval/${encodeURIComponent(requestId)}/${action}`;
  async function start() {
    if (
      flight.current ||
      challengeId ||
      (!startKey && !globalThis.crypto?.randomUUID)
    )
      return;
    const requestKey = startKey ?? globalThis.crypto.randomUUID();
    setStartKey(requestKey);
    flight.current = true;
    setBusy(true);
    setAttemptedStart(true);
    setMessage("");
    try {
      const response = await session.write(endpoint("start"), { requestKey });
      if (!live.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 409 || response.status === 400) {
        setStartKey(null);
        setAttemptedStart(false);
        setConfirmStart(false);
        setMessage(
          es
            ? "La solicitud anterior ya no está disponible. Solicita un código nuevo."
            : "The previous request is unavailable. Request a new code.",
        );
        return;
      }
      if (response.status !== 202) throw Error();
      const data = await response.json();
      if (!live.current) return;
      if (
        !data ||
        typeof data.challengeId !== "string" ||
        !uuid.test(data.challengeId)
      )
        throw Error();
      setChallengeId(data.challengeId);
      setConfirmStart(false);
      setMessage(
        es
          ? "Solicitud recibida. Si se cumplen las condiciones, recibirás un código por correo."
          : "Request received. If the conditions are met, you will receive a code by email.",
      );
    } catch {
      if (live.current)
        setMessage(
          es
            ? "No se confirmó el inicio. Reintenta la misma solicitud."
            : "Start was not confirmed. Retry the same request.",
        );
    } finally {
      flight.current = false;
      if (live.current) setBusy(false);
    }
  }
  async function resend() {
    if (
      !challengeId ||
      pending ||
      flight.current ||
      (!resendKey && !globalThis.crypto?.randomUUID)
    )
      return;
    const key = resendKey ?? globalThis.crypto.randomUUID();
    setResendKey(key);
    setCode("");
    flight.current = true;
    setBusy(true);
    setMessage("");
    try {
      const response = await session.write(endpoint("resend"), {
        challengeId,
        requestKey: key,
      });
      if (!live.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status !== 202) throw Error();
      setResendKey(null);
      setMessage(
        es
          ? "Solicitud de reenvío recibida; el envío depende de las condiciones vigentes. Usa solo el código más reciente."
          : "Resend request received; delivery depends on current conditions. Use only the latest code.",
      );
    } catch {
      if (live.current)
        setMessage(
          es
            ? "No se confirmó el reenvío. Reintenta la misma solicitud antes de usar un código."
            : "Resend was not confirmed. Retry the same request before using a code.",
        );
    } finally {
      flight.current = false;
      if (live.current) setBusy(false);
    }
  }
  function prepare() {
    const normalized = code.trim().toUpperCase();
    if (
      !challengeId ||
      resendKey ||
      !/^[A-HJ-NP-Z2-9]{8}$/.test(normalized) ||
      !globalThis.crypto?.randomUUID
    ) {
      setMessage(
        es
          ? "Introduce el código de ocho caracteres."
          : "Enter the eight-character code.",
      );
      return;
    }
    setMessage("");
    setSent(false);
    setPending({
      challengeId,
      requestKey: globalThis.crypto.randomUUID(),
      code: normalized,
    });
    setCode("");
  }
  async function approve() {
    if (!pending || flight.current) return;
    flight.current = true;
    setBusy(true);
    setSent(true);
    setMessage("");
    try {
      const response = await session.write(endpoint("approve"), pending);
      if (!live.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 204) {
        setPending(null);
        setCode("");
        onApplied();
        return;
      }
      if (
        response.status === 403 ||
        response.status === 400 ||
        response.status === 409
      ) {
        setPending(null);
        setMessage(
          es
            ? "No se aprobó la solicitud. Comprueba el código y vuelve a consultar la solicitud."
            : "The request was not approved. Check the code and reload the request.",
        );
        return;
      }
      throw Error();
    } catch {
      if (live.current)
        setMessage(
          es
            ? "Resultado no confirmado. Reintenta la misma aprobación."
            : "Result unconfirmed. Retry the same approval.",
        );
    } finally {
      flight.current = false;
      if (live.current) setBusy(false);
    }
  }
  const button = (label: string, action: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={action}
      style={[
        themed.outline,
        { padding: 10, borderWidth: 1, opacity: disabled ? 0.6 : 1 },
      ]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 8 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Aprobar cambio" : "Approve change"}
      </Text>
      {message ? (
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
      {!challengeId &&
        !attemptedStart &&
        !confirmStart &&
        button(
          es ? "Solicitar código" : "Request code",
          () => setConfirmStart(true),
          busy,
        )}
      {confirmStart && !attemptedStart && (
        <>
          <Text style={themed.text}>
            {es
              ? "¿Solicitar un código al correo verificado para aprobar este cambio?"
              : "Request a code to the verified email to approve this change?"}
          </Text>
          {button(
            es ? "Confirmar solicitud de código" : "Confirm code request",
            () => void start(),
            busy,
          )}
          {button(es ? "Volver" : "Back", () => setConfirmStart(false), busy)}
        </>
      )}
      {!challengeId &&
        attemptedStart &&
        button(
          es ? "Reintentar solicitud de código" : "Retry code request",
          () => void start(),
          busy,
        )}
      {challengeId && !pending && (
        <>
          <Text style={themed.text}>
            {es
              ? "Ingresa el código más reciente. La aprobación se revisará de nuevo en el servidor."
              : "Enter the latest code. The server will recheck the approval."}
          </Text>
          <TextInput
            placeholderTextColor={palette.muted}
            accessibilityLabel={es ? "Código de aprobación" : "Approval code"}
            autoCapitalize="characters"
            autoCorrect={false}
            editable={!busy && !resendKey}
            maxLength={8}
            value={code}
            onChangeText={setCode}
            style={[themed.input, { borderWidth: 1, padding: 8 }]}
          />
          {button(
            es ? "Revisar aprobación" : "Review approval",
            prepare,
            busy || !!resendKey,
          )}
          {button(
            resendKey
              ? es
                ? "Reintentar reenvío"
                : "Retry resend"
              : es
                ? "Solicitar reenvío"
                : "Request resend",
            () => void resend(),
            busy,
          )}
        </>
      )}
      {pending && (
        <>
          <Text style={themed.text}>
            {es
              ? "¿Aprobar los cambios mostrados en esta solicitud?"
              : "Approve the changes shown in this request?"}
          </Text>
          {button(
            sent
              ? es
                ? "Reintentar aprobación"
                : "Retry approval"
              : es
                ? "Confirmar aprobación"
                : "Confirm approval",
            () => void approve(),
            busy,
          )}
          {!sent &&
            button(
              es ? "Volver" : "Back",
              () => {
                setPending(null);
                setCode("");
              },
              busy,
            )}
        </>
      )}
    </View>
  );
}
