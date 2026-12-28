import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Locale } from "./messages";
import { post } from "./http";

export function PasswordReset({
  locale,
  initialEmail,
  back,
}: {
  locale: Locale;
  initialEmail: string;
  back: (email: string) => void;
}) {
  const es = locale === "es-MX";
  const [email, setEmail] = useState(initialEmail);
  const [step, setStep] = useState<"email" | "code" | "done">("email");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [remaining, setRemaining] = useState(0);
  const until = useRef(0);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, [step]);
  useEffect(() => {
    if (step !== "code" || !remaining) return;
    const timer = setTimeout(
      () =>
        setRemaining(
          Math.max(0, Math.ceil((until.current - Date.now()) / 1000)),
        ),
      1000,
    );
    return () => clearTimeout(timer);
  }, [remaining, step]);
  const failure = es
    ? "No se pudo completar la operación. Inténtalo más tarde."
    : "Unable to complete this request. Try again later.";
  async function request() {
    if (busy || remaining) return;
    setBusy(true);
    setError("");
    try {
      const response = await post("/api/v1/auth/password/reset/start", {
        email: email.trim(),
      });
      if (response.status !== 202) throw Error();
      setCode("");
      setStep("code");
      until.current = Date.now() + 120000;
      setRemaining(120);
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (step === "email") return request();
    if (password !== again) {
      setError(
        es ? "Las contraseñas no coinciden." : "Passwords do not match.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await post("/api/v1/auth/password/reset/confirm", {
        email: email.trim(),
        code,
        password,
      });
      if (response.status === 204) {
        setStep("done");
        setCode("");
        setPassword("");
        setAgain("");
        return;
      }
      if (
        response.status === 400 ||
        response.status === 403 ||
        response.status === 422
      ) {
        setError(
          response.status === 422
            ? es
              ? "Elige otra contraseña. Esta aparece en filtraciones."
              : "Choose a different password. This one appears in a breach."
            : es
              ? "Revisa el código y la contraseña. Si el código venció, solicita otro."
              : "Check the code and password. Request another code if it expired.",
        );
        return;
      }
      throw Error();
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="auth-panel" aria-labelledby="reset-title">
      <h1 ref={title} tabIndex={-1} id="reset-title">
        {step === "done"
          ? es
            ? "Contraseña actualizada"
            : "Password updated"
          : es
            ? "Restablecer contraseña"
            : "Reset password"}
      </h1>
      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}
      {step === "done" ? (
        <p role="status">
          {es
            ? "Cerramos las sesiones anteriores. Inicia sesión con tu nueva contraseña."
            : "Previous sessions were closed. Sign in with your new password."}
        </p>
      ) : (
        <form onSubmit={submit}>
          {step === "email" ? (
            <label>
              {es ? "Correo electrónico" : "Email"}
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={busy}
              />
            </label>
          ) : (
            <>
              <p role="status">
                {es
                  ? "Si existe una cuenta con ese correo, recibirás un código de un solo uso. Vence en 10 minutos."
                  : "If the account exists, you’ll receive a single-use code valid for 10 minutes."}
              </p>
              <label>
                {es ? "Código de recuperación" : "Reset code"}
                <input
                  required
                  autoComplete="one-time-code"
                  pattern="[A-HJ-NP-Z2-9]{8}"
                  value={code}
                  disabled={busy}
                  onChange={(e) => setCode(e.target.value.trim().toUpperCase())}
                />
              </label>
              <label>
                {es
                  ? "Nueva contraseña (mínimo 12 caracteres)"
                  : "New password (at least 12 characters)"}
                <input
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  required
                  disabled={busy}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <label>
                {es ? "Confirmar contraseña" : "Confirm password"}
                <input
                  type="password"
                  required
                  autoComplete="new-password"
                  disabled={busy}
                  value={again}
                  onChange={(e) => setAgain(e.target.value)}
                />
              </label>
            </>
          )}
          <button className="primary" disabled={busy}>
            {busy
              ? es
                ? "Procesando…"
                : "Working…"
              : step === "email"
                ? es
                  ? "Enviar código"
                  : "Send code"
                : es
                  ? "Guardar contraseña"
                  : "Save password"}
          </button>
          {step === "code" && (
            <button
              type="button"
              disabled={busy || remaining > 0}
              onClick={() => void request()}
            >
              {es ? "Solicitar otro código" : "Request another code"}
              {remaining > 0 ? " (" + remaining + " s)" : ""}
            </button>
          )}
        </form>
      )}
      <button type="button" disabled={busy} onClick={() => back(email.trim())}>
        {es ? "Volver al inicio de sesión" : "Back to sign in"}
      </button>
    </section>
  );
}
