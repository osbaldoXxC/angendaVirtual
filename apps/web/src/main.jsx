import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { resendLogin, startLogin, verifyLogin } from "./auth-client.js";
import "./style.css";
import "./auth.css";

const messages = {
  "es-MX": {
    language: "Idioma",
    skipToContent: "Ir al contenido principal",
    title: "Agenda Virtual",
    heading: "Tu agenda, en un solo lugar",
    notice:
      "La agenda estará disponible cuando se complete la conexión segura.",
    english: "English",
    spanish: "Español",
    signIn: "Iniciar sesión",
    email: "Correo electrónico",
    password: "Contraseña",
    continue: "Continuar",
    code: "Código de verificación",
    codeHelp: "Introduce los ocho caracteres del código enviado a tu correo.",
    verify: "Verificar código",
    resend: "Reenviar código",
    sent: "Si corresponde, recibirás un código en tu correo.",
    denied:
      "No se pudo verificar el código. Revisa los datos e inténtalo de nuevo.",
    sessionLimit:
      "Es necesario gestionar una sesión existente antes de continuar.",
    unavailable:
      "No se pudo completar la solicitud. Inténtalo de nuevo más tarde.",
    verified:
      "Sesión iniciada. La agenda estará disponible cuando se complete la conexión segura.",
    back: "Volver",
  },
  "en-US": {
    language: "Language",
    skipToContent: "Skip to main content",
    title: "Virtual Agenda",
    heading: "Your schedule, in one place",
    notice:
      "Your schedule will be available when the secure connection is complete.",
    english: "English",
    spanish: "Español",
    signIn: "Sign in",
    email: "Email address",
    password: "Password",
    continue: "Continue",
    code: "Verification code",
    codeHelp: "Enter the eight-character code sent to your email.",
    verify: "Verify code",
    resend: "Resend code",
    sent: "If applicable, a code will be sent to your email.",
    denied: "The code could not be verified. Check your details and try again.",
    sessionLimit: "An existing session must be managed before continuing.",
    unavailable: "The request could not be completed. Please try again later.",
    verified:
      "Signed in. Your schedule will be available when the secure connection is complete.",
    back: "Back",
  },
};

function App() {
  const [locale, setLocale] = useState("es-MX");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [proof, setProof] = useState(null);
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(false);
  const text = messages[locale];
  async function submitCredentials(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setStatus(null);
    try {
      const result = await startLogin(email, password);
      setPassword("");
      if (result.status === "challenge") {
        setProof(result.proof);
        setStatus("sent");
      } else {
        setStatus("unavailable");
      }
    } catch {
      setPassword("");
      setStatus("unavailable");
    } finally {
      setBusy(false);
    }
  }
  async function submitCode(event) {
    event.preventDefault();
    if (busy || !proof) return;
    setBusy(true);
    setStatus(null);
    try {
      const result = await verifyLogin(proof, code.trim().toUpperCase());
      if (result.status === "verified") {
        setProof(null);
        setCode("");
        setEmail("");
        setVerified(true);
      } else {
        setStatus(
          result.status === "session-limit" ? "sessionLimit" : result.status,
        );
      }
    } catch {
      setStatus("unavailable");
    } finally {
      setBusy(false);
    }
  }
  async function resendCode() {
    if (busy || !proof) return;
    setBusy(true);
    setStatus(null);
    try {
      const result = await resendLogin(proof, crypto.randomUUID());
      setStatus(result.status === "sent" ? "sent" : "unavailable");
    } catch {
      setStatus("unavailable");
    } finally {
      setBusy(false);
    }
  }
  function resetLogin() {
    setProof(null);
    setCode("");
    setPassword("");
    setStatus(null);
  }
  function changeLanguage(event) {
    const next = event.target.value;
    setLocale(next);
    document.documentElement.lang = next;
    document.title = messages[next].title;
  }
  return (
    <div className="page">
      <a href="#main-content">{text.skipToContent}</a>
      <header>
        <span className="brand">{text.title}</span>
        <label>
          {text.language}
          <select value={locale} onChange={changeLanguage}>
            <option value="es-MX" lang="es-MX">
              {text.spanish}
            </option>
            <option value="en-US" lang="en-US">
              {text.english}
            </option>
          </select>
        </label>
      </header>
      <main id="main-content" tabIndex={-1}>
        <h1>{text.heading}</h1>
        {verified ? (
          <p role="status">{text.verified}</p>
        ) : proof ? (
          <form className="auth-form" onSubmit={submitCode}>
            <h2>{text.signIn}</h2>
            <label htmlFor="login-code">{text.code}</label>
            <p id="login-code-help">{text.codeHelp}</p>
            <input
              id="login-code"
              autoComplete="one-time-code"
              autoCapitalize="characters"
              pattern="[A-HJ-NP-Za-hj-np-z2-9]{8}"
              maxLength={8}
              required
              aria-describedby="login-code-help"
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
            <div className="auth-actions">
              <button type="submit" disabled={busy}>
                {text.verify}
              </button>
              <button type="button" disabled={busy} onClick={resendCode}>
                {text.resend}
              </button>
              <button type="button" disabled={busy} onClick={resetLogin}>
                {text.back}
              </button>
            </div>
            {status && (
              <p role="status" aria-live="polite">
                {text[status]}
              </p>
            )}
          </form>
        ) : (
          <form className="auth-form" onSubmit={submitCredentials}>
            <h2>{text.signIn}</h2>
            <label htmlFor="login-email">{text.email}</label>
            <input
              id="login-email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
            <label htmlFor="login-password">{text.password}</label>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <button type="submit" disabled={busy}>
              {text.continue}
            </button>
            {status && (
              <p role="status" aria-live="polite">
                {text[status]}
              </p>
            )}
          </form>
        )}
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
