import { useState, type FormEvent } from "react";
import { post } from "./http";
import type { Locale } from "./messages";

const copy = {
  "es-MX": {
    title: "Crear cuenta",
    email: "Correo electrónico",
    begin: "Solicitar código",
    hint: "Si es posible continuar, recibirás un código por correo.",
    code: "Código de verificación",
    password: "Nueva contraseña",
    again: "Confirmar contraseña",
    verify: "Crear cuenta",
    resend: "Solicitar otro código",
    back: "Volver a iniciar sesión",
    generic: "Si corresponde, se procesó la solicitud de código.",
    bad: "No se pudo completar el registro. Revisa los datos o solicita un nuevo código.",
    unequal: "Las contraseñas no coinciden.",
    network:
      "No se pudo confirmar el resultado. Revisa tu conexión antes de intentarlo de nuevo.",
    done: "Cuenta creada. Ya puedes iniciar sesión.",
    working: "Procesando…",
  },
  "en-US": {
    title: "Create account",
    email: "Email address",
    begin: "Request code",
    hint: "If registration can continue, you will receive a code by email.",
    code: "Verification code",
    password: "New password",
    again: "Confirm password",
    verify: "Create account",
    resend: "Request another code",
    back: "Back to sign in",
    generic: "If applicable, your code request was processed.",
    bad: "Registration could not be completed. Check your details or request another code.",
    unequal: "Passwords do not match.",
    network:
      "The result could not be confirmed. Check your connection before trying again.",
    done: "Account created. You can now sign in.",
    working: "Processing…",
  },
} as const;

/** Registration secrets and the unverified email stay in component memory. */
export function Registration({
  locale,
  onBack,
}: {
  locale: Locale;
  onBack: () => void;
}) {
  const t = copy[locale];
  const [step, setStep] = useState<"email" | "verify" | "done">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function requestCode(resend: boolean) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await post(
        resend ? "/api/v1/auth/email/resend" : "/api/v1/auth/register",
        { email },
      );
      if (response.status === 202) {
        setStep("verify");
        setMessage(t.generic);
      } else setMessage(t.bad);
    } catch {
      setMessage(t.network);
    } finally {
      setBusy(false);
    }
  }
  async function verify(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (password !== again) {
      setMessage(t.unequal);
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await post("/api/v1/auth/email/verify", {
        email,
        code,
        password,
      });
      if (response.status === 204) {
        setPassword("");
        setAgain("");
        setCode("");
        setEmail("");
        setStep("done");
      } else setMessage(t.bad);
    } catch {
      setMessage(t.network);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="auth-panel" aria-labelledby="registration-title">
      <h1 id="registration-title">{t.title}</h1>
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
      {step === "email" && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void requestCode(false);
          }}
        >
          <label>
            {t.email}
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <button className="primary" disabled={busy}>
            {busy ? t.working : t.begin}
          </button>
        </form>
      )}
      {step === "verify" && (
        <>
          <p>{t.hint}</p>
          <form onSubmit={verify}>
            <label>
              {t.email}
              <input type="email" readOnly value={email} />
            </label>
            <label>
              {t.code}
              <input
                autoComplete="one-time-code"
                required
                pattern="[A-Z2-9]{8}"
                maxLength={8}
                value={code}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
              />
            </label>
            <label>
              {t.password}
              <input
                type="password"
                autoComplete="new-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            <label>
              {t.again}
              <input
                type="password"
                autoComplete="new-password"
                required
                value={again}
                onChange={(event) => setAgain(event.target.value)}
              />
            </label>
            <button className="primary" disabled={busy}>
              {busy ? t.working : t.verify}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void requestCode(true)}
            >
              {t.resend}
            </button>
          </form>
        </>
      )}
      {step === "done" && <p role="status">{t.done}</p>}
      <button type="button" disabled={busy} onClick={onBack}>
        {t.back}
      </button>
    </section>
  );
}
