import { LoadingSkeleton } from "./LoadingSkeleton";
import { RegenerateRecoveryCodes } from "./RegenerateRecoveryCodes";
import { useEffect, useRef, useState } from "react";
import { getWithSession, post } from "./http";
import type { Locale } from "./messages";

export function RecoveryCodes({
  locale,
  onUnauthorized,
}: {
  locale: Locale;
  onUnauthorized(): void;
}) {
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
    const hide = () => {
      if (document.visibilityState !== "visible") clear();
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      generation.current++;
      document.removeEventListener("visibilitychange", hide);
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
      const response = await getWithSession(
        "/api/v1/auth/recovery-codes/status",
      );
      if (turn !== generation.current) return;
      if (response.status === 401) {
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
      const response = await post("/api/v1/auth/recovery-codes/initialize", {});
      if (turn !== generation.current) return;
      if (response.status === 401) {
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
  return (
    <section>
      <h2>{es ? "Códigos de recuperación" : "Recovery codes"}</h2>
      {busy && <LoadingSkeleton shape="detail" locale={locale} />}
      {!open ? (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            void status();
          }}
        >
          {es ? "Consultar códigos de recuperación" : "Check recovery codes"}
        </button>
      ) : (
        <>
          {message && <p role="alert">{message}</p>}
          {codes ? (
            <>
              <p>
                {es
                  ? "Guarda estos códigos en un lugar seguro ahora. Solo se muestran una vez; cada uno es un secreto de recuperación."
                  : "Save these codes somewhere safe now. They are shown only once; each is a recovery secret."}
              </p>
              <ul>
                {codes.map((code) => (
                  <li key={code}>
                    <code>{code}</code>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              {initialized === true && (
                <>
                  <p>
                    {es
                      ? "Los códigos ya fueron emitidos; no se pueden mostrar de nuevo."
                      : "Codes have already been issued and cannot be shown again."}
                  </p>
                  {!regenerating ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setRegenerating(true)}
                    >
                      {es ? "Regenerar códigos" : "Regenerate codes"}
                    </button>
                  ) : (
                    <RegenerateRecoveryCodes
                      locale={locale}
                      onClose={() => setRegenerating(false)}
                      onIssued={(next) => {
                        setRegenerating(false);
                        setCodes(next);
                      }}
                    />
                  )}
                </>
              )}
              {initialized === false && !confirming && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirming(true)}
                >
                  {es ? "Preparar emisión" : "Prepare issuance"}
                </button>
              )}
              {initialized === false && confirming && (
                <>
                  <p>
                    {es
                      ? "Confirma la emisión inicial. Guarda los códigos cuando aparezcan: no podrás volver a verlos."
                      : "Confirm initial issuance. Save the codes when they appear: they cannot be shown again."}
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void initialize()}
                  >
                    {es ? "Confirmar emisión" : "Confirm issuance"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirming(false)}
                  >
                    {es ? "Volver" : "Back"}
                  </button>
                </>
              )}
              {initialized === null && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void status()}
                >
                  {es ? "Consultar estado" : "Check status"}
                </button>
              )}
            </>
          )}
          <button type="button" disabled={busy} onClick={clear}>
            {es ? "Cerrar" : "Close"}
          </button>
        </>
      )}
    </section>
  );
}
