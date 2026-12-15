import { useEffect, useRef, useState } from "react";
import { post } from "./http";
import type { Locale } from "./messages";

export function RegenerateRecoveryCodes({
  locale,
  onIssued,
  onClose,
}: {
  locale: Locale;
  onIssued(codes: string[]): void;
  onClose(): void;
}) {
  const es = locale === "es-MX";
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState("");
  const [proof, setProof] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [startId, setStartId] = useState<string | null>(null);
  const [resendId, setResendId] = useState<string | null>(null);
  const [resendAfter, setResendAfter] = useState(0);
  const [now, setNow] = useState(Date.now());
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  useEffect(() => {
    if (!challenge || resendAfter <= now) return;
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.min(1000, resendAfter - now),
    );
    return () => clearTimeout(timer);
  }, [challenge, resendAfter, now]);
  async function start() {
    if (flight.current || !password) return;
    if (!startId && !globalThis.crypto?.randomUUID) {
      setMessage(
        es
          ? "No se puede generar una clave segura."
          : "A secure request key cannot be generated.",
      );
      return;
    }
    const requestId = startId ?? globalThis.crypto.randomUUID();
    setStartId(requestId);
    flight.current = true;
    setBusy(true);
    setMessage("");
    const secret = password;
    setPassword("");
    const turn = generation.current;
    try {
      const response = await post("/api/v1/auth/reauth/start", {
        password: secret,
        requestId,
      });
      if (turn !== generation.current) return;
      if (response.status === 404) {
        setMessage(
          es
            ? "La reautenticación no está disponible en este servicio."
            : "Reauthentication is not available on this service.",
        );
        return;
      }
      if (response.status === 409) {
        setStartId(null);
        setMessage(
          es
            ? "El código anterior ya no está disponible. Introduce tu contraseña para empezar de nuevo."
            : "The previous code is no longer available. Enter your password to start again.",
        );
        return;
      }
      if (response.status >= 500) throw Error();
      if (response.status !== 202) {
        setMessage(
          es
            ? "No se pudo iniciar la reautenticación. Comprueba la sesión y la contraseña o inténtalo más tarde."
            : "Could not start reauthentication. Check the session and password or try later.",
        );
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        typeof data.challengeId !== "string" ||
        !/^[0-9a-f-]{36}$/i.test(data.challengeId)
      )
        throw Error();
      setChallenge(data.challengeId);
      setStartId(null);
      setResendId(null);
      const time = Date.now();
      setNow(time);
      setResendAfter(time + 120000);
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "No se pudo confirmar el inicio. Vuelve a introducir tu contraseña para reintentar la misma solicitud."
            : "The start could not be confirmed. Re-enter your password to retry the same request.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function resend() {
    if (flight.current || !challenge || Date.now() < resendAfter) return;
    if (!resendId && !globalThis.crypto?.randomUUID) {
      setMessage(
        es
          ? "No se puede generar una clave segura."
          : "A secure request key cannot be generated.",
      );
      return;
    }
    const requestId = resendId ?? globalThis.crypto.randomUUID();
    setResendId(requestId);
    flight.current = true;
    setBusy(true);
    setMessage("");
    setCode("");
    const turn = generation.current;
    const time = Date.now();
    setNow(time);
    setResendAfter(time + 120000);
    try {
      const response = await post("/api/v1/auth/reauth/resend", {
        challengeId: challenge,
        requestId,
      });
      if (turn !== generation.current) return;
      if (response.status === 404) {
        setResendId(null);
        setMessage(
          es
            ? "El reenvío no está disponible en este servicio."
            : "Resending is not available on this service.",
        );
        return;
      }
      if (response.status === 202) {
        setResendId(null);
        setMessage(
          es
            ? "Solicitud recibida. El servidor aplica límites de espera; la entrega no está confirmada."
            : "Request received. Server waiting limits apply; delivery is not confirmed.",
        );
        return;
      }
      if (response.status === 400 || response.status === 401) {
        setResendId(null);
        setChallenge("");
        setMessage(
          es
            ? "No se pudo autorizar la solicitud. Inicia de nuevo."
            : "The request could not be authorized. Start again.",
        );
        return;
      }
      throw Error();
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "No se pudo confirmar la solicitud. Tras la espera, reintenta la misma solicitud."
            : "The request could not be confirmed. After the wait, retry the same request.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function verify() {
    if (flight.current || !challenge || !/^[A-HJ-NP-Z2-9]{8}$/.test(code)) {
      setMessage(
        es
          ? "Introduce el código de ocho caracteres."
          : "Enter the eight-character code.",
      );
      return;
    }
    flight.current = true;
    setBusy(true);
    setMessage("");
    const secret = code;
    setCode("");
    const turn = generation.current;
    try {
      const response = await post("/api/v1/auth/reauth/verify", {
        challengeId: challenge,
        code: secret,
      });
      if (turn !== generation.current) return;
      if (response.status === 404) {
        setChallenge("");
        setMessage(
          es
            ? "La reautenticación no está disponible en este servicio."
            : "Reauthentication is not available on this service.",
        );
        return;
      }
      if (response.status !== 200) {
        setChallenge("");
        setMessage(
          es
            ? "No se pudo verificar el código o la sesión. Inicia de nuevo."
            : "The code or session could not be verified. Start again.",
        );
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        typeof data.proof !== "string" ||
        !/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(data.proof)
      )
        throw Error();
      setChallenge("");
      setResendId(null);
      setProof(data.proof);
    } catch {
      if (turn === generation.current) {
        setChallenge("");
        setMessage(
          es
            ? "No se pudo confirmar la verificación. Inicia de nuevo."
            : "Verification could not be confirmed. Start again.",
        );
      }
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function regenerate() {
    if (flight.current || !proof) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const secret = proof;
    setProof("");
    const turn = generation.current;
    try {
      const response = await post("/api/v1/auth/recovery-codes/regenerate", {
        proof: secret,
      });
      if (turn !== generation.current) return;
      if (response.status === 404) {
        setMessage(
          es
            ? "La regeneración no está disponible en este servicio."
            : "Regeneration is not available on this service.",
        );
        return;
      }
      if (response.status === 401 || response.status === 400) {
        setMessage(
          es
            ? "La autorización ya no es válida. Inicia de nuevo."
            : "Authorization is no longer valid. Start again.",
        );
        return;
      }
      if (response.status !== 200) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.codes) ||
        data.codes.length !== 10 ||
        !data.codes.every(
          (x: unknown) =>
            typeof x === "string" && /^[A-Za-z0-9_-]{32}$/.test(x),
        ) ||
        new Set(data.codes).size !== 10
      )
        throw Error();
      onIssued(data.codes);
    } catch {
      if (turn === generation.current) {
        setUncertain(true);
        setMessage(
          es
            ? "No se pudo confirmar el resultado. Los códigos anteriores podrían haber sido reemplazados y los nuevos no pueden recuperarse de esta respuesta."
            : "The result could not be confirmed. Previous codes may have been replaced and the new codes cannot be recovered from this response.",
        );
      }
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  return (
    <section>
      <h3>{es ? "Regenerar códigos" : "Regenerate codes"}</h3>
      <p>
        {es
          ? "Al confirmar, los códigos anteriores dejarán de funcionar. Guarda los nuevos: solo se mostrarán una vez."
          : "On confirmation, previous codes will stop working. Save the new codes: they will be shown only once."}
      </p>
      {message && <p role="alert">{message}</p>}
      {!uncertain &&
        (!challenge && !proof ? (
          <>
            <label>
              {es ? "Contraseña" : "Password"}
              <input
                type="password"
                autoComplete="current-password"
                disabled={busy}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <button
              type="button"
              disabled={busy || !password}
              onClick={() => void start()}
            >
              {es ? "Continuar" : "Continue"}
            </button>
          </>
        ) : challenge ? (
          <>
            <label>
              {es ? "Código de verificación" : "Verification code"}
              <input
                autoComplete="one-time-code"
                disabled={busy}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
              />
            </label>
            <button type="button" disabled={busy} onClick={() => void verify()}>
              {es ? "Verificar" : "Verify"}
            </button>
            <p>
              {es
                ? "El servidor puede limitar los reenvíos y no confirma la entrega."
                : "The server may limit resends and does not confirm delivery."}
            </p>
            <button
              type="button"
              disabled={busy || now < resendAfter}
              onClick={() => void resend()}
            >
              {resendId
                ? es
                  ? "Reintentar el mismo reenvío"
                  : "Retry the same resend"
                : es
                  ? "Solicitar reenvío"
                  : "Request resend"}
              {now < resendAfter
                ? ` (${Math.ceil((resendAfter - now) / 1000)} s)`
                : ""}
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => void regenerate()}
          >
            {es ? "Confirmar reemplazo de códigos" : "Confirm code replacement"}
          </button>
        ))}
      <button type="button" disabled={busy} onClick={onClose}>
        {es ? "Cerrar" : "Close"}
      </button>
    </section>
  );
}
