import { AppointmentIcon } from "./AppointmentIcon";
import { useEffect, useRef, useState } from "react";
import { post } from "./http";
import type { Locale } from "./messages";

type Attempt = { challengeId: string; requestKey: string; code: string };
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Code and pending receipt remain in component memory only. The server is the authority. */
export function ApproveChangeRequest({
  requestId,
  locale,
  onUnauthorized,
  onLockChange,
  onApplied,
}: {
  requestId: string;
  locale: Locale;
  onUnauthorized(): void;
  onLockChange(value: boolean): void;
  onApplied(): void;
}) {
  const es = locale === "es-MX",
    live = useRef(true),
    flight = useRef(false);
  const [stage, setStage] = useState<
    "idle" | "start-confirm" | "code" | "approve-confirm" | "done"
  >("idle");
  const [challenge, setChallenge] = useState(""),
    [code, setCode] = useState(""),
    [attempt, setAttempt] = useState<Attempt | null>(null);
  const [startKey, setStartKey] = useState<string | null>(null),
    [resendKey, setResendKey] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const base = `/api/v1/approval/${encodeURIComponent(requestId)}`;
  async function start() {
    if (flight.current || (!startKey && !globalThis.crypto?.randomUUID)) return;
    const requestKey = startKey ?? globalThis.crypto.randomUUID();
    setStartKey(requestKey);
    flight.current = true;
    setBusy(true);
    onLockChange(true);
    setMessage("");
    try {
      const response = await post(`${base}/start`, { requestKey });
      if (!live.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if ([400, 403, 404, 409].includes(response.status)) {
        setStartKey(null);
        setStage("idle");
        onLockChange(false);
        setMessage(
          es
            ? "No se pudo iniciar la aprobación."
            : "Could not start approval.",
        );
        return;
      }
      if (!response.ok) throw Error();
      const result = await response.json();
      if (!live.current) return;
      if (
        typeof result?.challengeId !== "string" ||
        !uuid.test(result.challengeId)
      )
        throw Error();
      setChallenge(result.challengeId);
      setStartKey(null);
      setCode("");
      setStage("code");
      onLockChange(false);
      setMessage(
        es
          ? "Si corresponde, se solicitó el envío de un código; esto no confirma su entrega."
          : "If eligible, a code was requested; delivery is not confirmed.",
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
      flight.current ||
      !challenge ||
      attempt ||
      (!resendKey && !globalThis.crypto?.randomUUID)
    )
      return;
    const requestKey = resendKey ?? globalThis.crypto.randomUUID();
    setResendKey(requestKey);
    setCode("");
    flight.current = true;
    setBusy(true);
    onLockChange(true);
    setMessage("");
    try {
      const response = await post(`${base}/resend`, {
        challengeId: challenge,
        requestKey,
      });
      if (!live.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 202) {
        setResendKey(null);
        onLockChange(false);
        setMessage(
          es
            ? "Si se cumplen las condiciones, se solicitó otro código. El anterior puede haber dejado de ser válido."
            : "If eligible, another code was requested. The previous code may no longer be valid.",
        );
        return;
      }
      if (response.status === 400) {
        setResendKey(null);
        onLockChange(false);
        setMessage(
          es
            ? "No se pudo solicitar otro código."
            : "Could not request another code.",
        );
        return;
      }
      throw Error();
    } catch {
      if (live.current)
        setMessage(
          es
            ? "Resultado incierto. Reintenta la misma solicitud de reenvío."
            : "Result uncertain. Retry the same resend request.",
        );
    } finally {
      flight.current = false;
      if (live.current) setBusy(false);
    }
  }
  function prepare() {
    const value = code.trim().toUpperCase();
    if (!/^[A-HJ-NP-Z2-9]{8}$/.test(value) || !globalThis.crypto?.randomUUID) {
      setMessage(
        es
          ? "Revisa el código de ocho caracteres."
          : "Check the eight-character code.",
      );
      return;
    }
    setAttempt({
      challengeId: challenge,
      requestKey: globalThis.crypto.randomUUID(),
      code: value,
    });
    setCode("");
    setMessage("");
    setStage("approve-confirm");
    onLockChange(true);
  }
  async function approve() {
    if (!attempt || flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    try {
      const response = await post(`${base}/approve`, attempt);
      if (!live.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 204) {
        setAttempt(null);
        setChallenge("");
        setStage("done");
        onLockChange(false);
        onApplied();
        return;
      }
      if ([400, 403, 409].includes(response.status)) {
        setAttempt(null);
        setStage("code");
        onLockChange(false);
        setMessage(
          es
            ? "No se pudo aprobar. El código, la solicitud o sus condiciones pueden no ser válidos."
            : "Could not approve. The code, request or its conditions may no longer be valid.",
        );
        return;
      }
      throw Error();
    } catch {
      if (live.current)
        setMessage(
          es
            ? "Resultado incierto. Reintenta la misma aprobación para conocer el resultado."
            : "Result uncertain. Retry the same approval to determine the result.",
        );
    } finally {
      flight.current = false;
      if (live.current) setBusy(false);
    }
  }
  return (
    <section>
      {stage !== "idle" && (
        <h4>{es ? "Aprobar solicitud" : "Approve request"}</h4>
      )}
      {message && <p role="status">{message}</p>}
      {stage === "idle" && (
        <button
          className="primary team-approve"
          type="button"
          onClick={() => {
            setMessage("");
            setStage("start-confirm");
          }}
        >
          <AppointmentIcon name="complete" />
          {es ? "Aprobar solicitud" : "Approve request"}
        </button>
      )}
      {stage === "start-confirm" && (
        <>
          <p>
            {es
              ? "Se solicitará un código al correo verificado para aprobar esta solicitud. Revisa los cambios mostrados antes de continuar."
              : "A code will be requested at the verified email to approve this request. Review the changes above before continuing."}
          </p>
          <button type="button" disabled={busy} onClick={() => void start()}>
            {startKey
              ? es
                ? "Reintentar solicitud"
                : "Retry request"
              : es
                ? "Confirmar solicitud de código"
                : "Confirm code request"}
          </button>
          {!startKey && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setStage("idle")}
            >
              {es ? "Volver" : "Back"}
            </button>
          )}
        </>
      )}
      {stage === "code" && (
        <>
          <label>
            {es ? "Código de aprobación" : "Approval code"}
            <input
              autoComplete="one-time-code"
              value={code}
              disabled={busy || !!resendKey}
              maxLength={8}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
            />
          </label>
          <button
            type="button"
            disabled={busy || !!resendKey}
            onClick={prepare}
          >
            {es ? "Revisar aprobación" : "Review approval"}
          </button>
          <button type="button" disabled={busy} onClick={() => void resend()}>
            {resendKey
              ? es
                ? "Reintentar reenvío"
                : "Retry resend"
              : es
                ? "Solicitar otro código"
                : "Request another code"}
          </button>
        </>
      )}
      {stage === "approve-confirm" && (
        <>
          <p>
            {es
              ? "Confirma que deseas aplicar los cambios mostrados. El servidor volverá a comprobar permisos y vigencia."
              : "Confirm that you want to apply the changes shown. The server will recheck authorization and validity."}
          </p>
          <button type="button" disabled={busy} onClick={() => void approve()}>
            {es
              ? "Confirmar o reintentar aprobación"
              : "Confirm or retry approval"}
          </button>
          {!busy && !message && (
            <button
              type="button"
              onClick={() => {
                setAttempt(null);
                setStage("code");
                onLockChange(false);
              }}
            >
              {es ? "Volver" : "Back"}
            </button>
          )}
        </>
      )}
      {stage === "done" && (
        <p role="status">
          {es
            ? "Aprobación confirmada por el servidor."
            : "Approval confirmed by the server."}
        </p>
      )}
    </section>
  );
}
