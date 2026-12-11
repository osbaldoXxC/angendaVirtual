import React, { useState } from "react";

const copy = {
  "es-MX": {
    title: "Crear cuenta", email: "Correo electrónico", request: "Solicitar código", back: "Volver al inicio de sesión",
    sent: "Si corresponde, recibirás un código en tu correo.", code: "Código de verificación", codeHelp: "Introduce exactamente los ocho caracteres del código recibido.",
    password: "Nueva contraseña", confirm: "Repetir contraseña", passwordHelp: "Usa entre 12 y 1024 caracteres. Se conservan los espacios.",
    invalid: "Revisa el código y las contraseñas. Deben coincidir y cumplir la longitud indicada.", verify: "Verificar y crear cuenta", resend: "Reenviar código",
    denied: "No se pudo completar la verificación. Revisa los datos e inténtalo de nuevo.", unavailable: "No se pudo completar la solicitud. Inténtalo más tarde.",
    uncertain: "No se pudo confirmar el resultado. Intenta iniciar sesión antes de repetir el registro.", success: "Cuenta verificada. Inicia sesión para continuar.", signIn: "Ir a iniciar sesión",
  },
  "en-US": {
    title: "Create account", email: "Email address", request: "Request code", back: "Back to sign in",
    sent: "If applicable, a code will be sent to your email.", code: "Verification code", codeHelp: "Enter the exact eight characters of the code you received.",
    password: "New password", confirm: "Repeat password", passwordHelp: "Use 12 to 1024 characters. Spaces are preserved.",
    invalid: "Check the code and passwords. The passwords must match and meet the stated length.", verify: "Verify and create account", resend: "Resend code",
    denied: "Verification could not be completed. Check your details and try again.", unavailable: "The request could not be completed. Please try again later.",
    uncertain: "The result could not be confirmed. Try signing in before repeating registration.", success: "Account verified. Sign in to continue.", signIn: "Go to sign in",
  },
};

async function post(path, body) {
  return fetch(`/api/v1/auth${path}`, {
    method: "POST", credentials: "include", cache: "no-store",
    headers: { "Content-Type": "application/json", "X-Agenda-CSRF": "1" },
    body: JSON.stringify(body),
  });
}

function validPassword(value) {
  if (value.length > 4096) return false;
  for (let i = 0; i < value.length; i += 1) {
    const unit = value.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) return false;
  }
  const length = Array.from(value.normalize("NFC")).length;
  return length >= 12 && length <= 1024;
}

export default function Registration({ locale, onClose }) {
  const t = copy[locale];
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [step, setStep] = useState("request");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function requestCode(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setStatus("");
    try {
      const response = await post("/register", { email });
      if (response.status === 202) { setStep("verify"); setStatus("sent"); }
      else setStatus("unavailable");
    } catch { setStatus("unavailable"); }
    finally { setBusy(false); }
  }

  async function resend() {
    if (busy) return;
    setBusy(true); setStatus(""); setCode("");
    try {
      const response = await post("/email/resend", { email });
      setStatus(response.status === 202 ? "sent" : "unavailable");
    } catch { setStatus("unavailable"); }
    finally { setBusy(false); }
  }

  async function verify(event) {
    event.preventDefault();
    if (busy) return;
    if (!/^[A-Z2-9]{8}$/.test(code) || !validPassword(password) || password !== confirmation) {
      setStatus("invalid"); return;
    }
    setBusy(true); setStatus("");
    try {
      const response = await post("/email/verify", { email, code, password });
      setPassword(""); setConfirmation("");
      if (response.status === 204) { setCode(""); setEmail(""); setStep("success"); }
      else if (response.status === 400) setStatus("denied");
      else if (response.status >= 500) { setCode(""); setStep("uncertain"); }
      else setStatus("unavailable");
    } catch {
      setPassword(""); setConfirmation(""); setCode(""); setStep("uncertain");
    } finally { setBusy(false); }
  }

  return <section className="auth-form" aria-labelledby="registration-heading">
    <h2 id="registration-heading">{t.title}</h2>
    {step === "request" && <form onSubmit={requestCode}>
      <label htmlFor="register-email">{t.email}</label>
      <input id="register-email" type="email" autoComplete="email" required disabled={busy} value={email} onChange={(event) => setEmail(event.target.value)} />
      <button type="submit" disabled={busy}>{t.request}</button>
    </form>}
    {step === "verify" && <form onSubmit={verify}>
      <p>{t.email}: {email}</p>
      <label htmlFor="registration-code">{t.code}</label><p id="registration-code-help">{t.codeHelp}</p>
      <input id="registration-code" autoComplete="one-time-code" pattern="[A-Z2-9]{8}" maxLength={8} required disabled={busy} aria-describedby="registration-code-help" value={code} onChange={(event) => setCode(event.target.value)} />
      <label htmlFor="registration-password">{t.password}</label><p id="registration-password-help">{t.passwordHelp}</p>
      <input id="registration-password" type="password" autoComplete="new-password" maxLength={4096} required disabled={busy} aria-describedby="registration-password-help" value={password} onChange={(event) => setPassword(event.target.value)} />
      <label htmlFor="registration-confirm">{t.confirm}</label>
      <input id="registration-confirm" type="password" autoComplete="new-password" maxLength={4096} required disabled={busy} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
      <div className="auth-actions"><button type="submit" disabled={busy}>{t.verify}</button><button type="button" disabled={busy} onClick={resend}>{t.resend}</button></div>
    </form>}
    {(step === "success" || step === "uncertain") && <p role="status">{t[step]}</p>}
    {status && <p role="status">{t[status]}</p>}
    <button type="button" disabled={busy} onClick={onClose}>{step === "success" || step === "uncertain" ? t.signIn : t.back}</button>
  </section>;
}
