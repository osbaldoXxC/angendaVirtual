import { useNativeTheme } from "./native-theme";
import { RegenerateRecoveryCodes } from "./RegenerateRecoveryCodes";
import { useEffect, useRef, useState } from "react";
import { AppState, Pressable, Text, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";

export function RecoveryCodes({
  locale,
  session,
  onUnauthorized,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
}) {
  const { themed } = useNativeTheme();
  const es = locale === "es-MX";
  const [open, setOpen] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [initialized, setInitialized] = useState<boolean | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const flight = useRef(false);
  const generation = useRef(0);
  function clear() {
    generation.current++;
    setCodes(null);
    setRegenerating(false);
    setInitialized(null);
    setConfirming(false);
    setMessage("");
    setOpen(false);
    setBusy(false);
  }
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") clear();
    });
    return () => {
      generation.current++;
      subscription.remove();
    };
  }, []);
  async function status() {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    setConfirming(false);
    const turn = generation.current;
    try {
      const response = await session.read("/api/v1/auth/recovery-codes/status");
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (typeof data.initialized !== "boolean") throw Error();
      setInitialized(data.initialized);
    } catch {
      if (turn === generation.current) {
        setInitialized(null);
        setMessage(
          es ? "No se pudo consultar el estado." : "Could not load the status.",
        );
      }
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function initialize() {
    if (flight.current || initialized !== false || !confirming) return;
    flight.current = true;
    setBusy(true);
    setConfirming(false);
    setInitialized(null);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await session.write(
        "/api/v1/auth/recovery-codes/initialize",
        {},
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 409) {
        setInitialized(true);
        setMessage(
          es
            ? "Los códigos ya fueron emitidos y no se pueden volver a mostrar."
            : "Codes were already issued and cannot be shown again.",
        );
        return;
      }
      if (response.status !== 201) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.codes) ||
        data.codes.length !== 10 ||
        !data.codes.every(
          (code: unknown) =>
            typeof code === "string" && /^[A-Za-z0-9_-]{32}$/.test(code),
        ) ||
        new Set(data.codes).size !== 10
      )
        throw Error();
      setCodes(data.codes);
      setInitialized(true);
    } catch {
      if (turn === generation.current) {
        setInitialized(null);
        setMessage(
          es
            ? "No se pudo confirmar la emisión. Consulta el estado; si se emitieron, los códigos no se pueden volver a mostrar."
            : "Issuance could not be confirmed. Check the status; if issued, the codes cannot be shown again.",
        );
      }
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
      style={[
        themed.outline,
        { padding: 12, borderWidth: 1, opacity: busy ? 0.6 : 1 },
      ]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ padding: 12, gap: 10 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Códigos de recuperación" : "Recovery codes"}
      </Text>
      {!open ? (
        button(
          es ? "Consultar códigos de recuperación" : "Check recovery codes",
          () => {
            setOpen(true);
            void status();
          },
        )
      ) : (
        <>
          {message ? (
            <Text style={themed.text} accessibilityRole="alert">
              {message}
            </Text>
          ) : null}
          {codes ? (
            <>
              <Text style={themed.text}>
                {es
                  ? "Guarda estos códigos en un lugar seguro ahora. Solo se muestran una vez; cada uno es un secreto de recuperación."
                  : "Save these codes somewhere safe now. They are shown only once; each is a recovery secret."}
              </Text>
              {codes.map((code) => (
                <Text style={themed.text} selectable key={code}>
                  {code}
                </Text>
              ))}
            </>
          ) : (
            <>
              {initialized === true && (
                <>
                  <Text style={themed.text}>
                    {es
                      ? "Los códigos ya fueron emitidos; no se pueden mostrar de nuevo."
                      : "Codes have already been issued and cannot be shown again."}
                  </Text>
                  {!regenerating ? (
                    button(es ? "Regenerar códigos" : "Regenerate codes", () =>
                      setRegenerating(true),
                    )
                  ) : (
                    <RegenerateRecoveryCodes
                      locale={locale}
                      session={session}
                      onClose={() => setRegenerating(false)}
                      onIssued={(next) => {
                        setRegenerating(false);
                        setCodes(next);
                      }}
                    />
                  )}
                </>
              )}
              {initialized === false &&
                !confirming &&
                button(es ? "Preparar emisión" : "Prepare issuance", () =>
                  setConfirming(true),
                )}
              {initialized === false && confirming && (
                <>
                  <Text style={themed.text}>
                    {es
                      ? "Confirma la emisión inicial. Guarda los códigos cuando aparezcan: no podrás volver a verlos."
                      : "Confirm initial issuance. Save the codes when they appear: they cannot be shown again."}
                  </Text>
                  {button(
                    es ? "Confirmar emisión" : "Confirm issuance",
                    () => void initialize(),
                  )}
                  {button(es ? "Volver" : "Back", () => setConfirming(false))}
                </>
              )}
              {initialized === null &&
                button(
                  es ? "Consultar estado" : "Check status",
                  () => void status(),
                )}
            </>
          )}
          {button(es ? "Cerrar" : "Close", clear)}
        </>
      )}
    </View>
  );
}
