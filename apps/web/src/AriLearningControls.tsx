import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useState } from "react";
import { getWithSession, post } from "./http";
import type { Locale } from "./messages";

type Learning = { enabled: boolean; available: boolean };
const path = "/api/v1/ml/voice/learning";

async function readResult(response: Response): Promise<Learning> {
  if (!response.ok) throw new Error("unavailable");
  const value: unknown = await response.json();
  if (
    !value ||
    typeof value !== "object" ||
    !("enabled" in value) ||
    typeof value.enabled !== "boolean" ||
    !("available" in value) ||
    typeof value.available !== "boolean"
  )
    throw new Error("invalid response");
  return { enabled: value.enabled, available: value.available };
}

export function AriLearningControls({ locale }: { locale: Locale }) {
  const es = locale === "es-MX";
  const [state, setState] = useState<Learning>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const [confirmErase, setConfirmErase] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    setError(false);
    setBusy(true);
    let active = true;
    void getWithSession(path)
      .then(readResult)
      .then((value) => {
        if (active) setState(value);
      })
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [retry]);
  async function change(action: "enable" | "pause" | "erase") {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      setState(await readResult(await post(path, { action })));
      setConfirmErase(false);
    } catch {
      setState(undefined);
      setConfirmErase(false);
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="ari-learning" aria-labelledby="ari-learning-heading">
      <h3 id="ari-learning-heading">
        {es ? "Aprendizaje de Ari" : "Ari learning"}
      </h3>
      <p>
        {es
          ? "Puedes permitir que Ari use correcciones de citas guardadas para mejorar sus sugerencias. El aprendizaje usa categorías, sin audio ni transcripciones. Puedes pausarlo o borrar las señales de tu cuenta."
          : "You can let Ari use corrections to saved appointments to improve its suggestions. Learning uses categories, without audio or transcripts. You can pause it or erase your account's signals."}
      </p>
      {busy && (
        <p role="status">
          <LoadingSkeleton shape="field" />
          {es ? "Consultando…" : "Checking…"}
        </p>
      )}
      {error && (
        <p role="alert">
          {es
            ? "No se pudo verificar el aprendizaje. Inténtalo de nuevo."
            : "Could not verify learning. Please try again."}
          <button
            type="button"
            disabled={busy}
            onClick={() => setRetry((value) => value + 1)}
          >
            {es ? "Consultar estado" : "Check status"}
          </button>
        </p>
      )}
      {state && !state.available && (
        <p role="status">
          {es
            ? "El aprendizaje no está disponible."
            : "Learning is unavailable."}
        </p>
      )}
      {state && state.available && (
        <>
          <p>
            {state.enabled
              ? es
                ? "Activado"
                : "Enabled"
              : es
                ? "Pausado"
                : "Paused"}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void change(state.enabled ? "pause" : "enable")}
          >
            {state.enabled
              ? es
                ? "Pausar aprendizaje"
                : "Pause learning"
              : es
                ? "Activar aprendizaje"
                : "Enable learning"}
          </button>
          {!confirmErase ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmErase(true)}
            >
              {es ? "Borrar aprendizaje" : "Erase learning"}
            </button>
          ) : (
            <div>
              <p>
                {es
                  ? "¿Borrar las señales de aprendizaje de esta cuenta?"
                  : "Erase this account's learning signals?"}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void change("erase")}
              >
                {es ? "Sí, borrar aprendizaje" : "Yes, erase learning"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmErase(false)}
              >
                {es ? "Cancelar" : "Cancel"}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
