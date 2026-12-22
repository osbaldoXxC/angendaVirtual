import { useEffect, useRef, useState } from "react";
import { getWithSession, post } from "./http";
import type { Locale } from "./messages";

export function ReminderPreferences({
  active = false,
  locale,
  onUnauthorized,
}: {
  active?: boolean;
  locale: Locale;
  onUnauthorized(): void;
}) {
  const es = locale === "es-MX";
  const [value, setValue] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  function accept(data: unknown) {
    const offsets = (data as { offsetsMs?: unknown })?.offsetsMs;
    if (
      !Array.isArray(offsets) ||
      offsets.length > 20 ||
      !offsets.every(
        (x) => Number.isSafeInteger(x) && x >= 60000 && x <= 31536000000,
      ) ||
      new Set(offsets).size !== offsets.length
    )
      return false;
    setValue(offsets.join(", "));
    setLoaded(true);
    return true;
  }
  useEffect(() => {
    if (active) void load();
  }, [active]);
  async function load() {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await getWithSession("/api/v1/reminder-preferences/");
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (!accept(data)) throw Error();
    } catch {
      if (turn === generation.current) {
        setLoaded(false);
        setMessage(
          es
            ? "No se pudieron cargar las preferencias."
            : "Could not load preferences.",
        );
      }
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function save() {
    if (flight.current || !loaded) return;
    const parts = value.trim() ? value.split(",").map((x) => x.trim()) : [];
    if (
      parts.some((x) => !/^\d+$/.test(x)) ||
      parts.some(
        (x) =>
          !Number.isSafeInteger(Number(x)) ||
          Number(x) < 60000 ||
          Number(x) > 31536000000,
      ) ||
      new Set(parts.map(Number)).size !== parts.length ||
      parts.length > 20
    ) {
      setMessage(
        es
          ? "Usa hasta 20 valores distintos entre 60000 y 31536000000 milisegundos."
          : "Use up to 20 distinct values between 60000 and 31536000000 milliseconds.",
      );
      return;
    }
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await post("/api/v1/reminder-preferences/update", {
        offsetsMs: parts.map(Number),
      });
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 409) {
        const data = await response.json().catch(() => null);
        if (turn !== generation.current) return;
        setMessage(
          data?.code === "PENDING_REMINDERS"
            ? es
              ? "Hay recordatorios pendientes; no se pueden cambiar las preferencias ahora."
              : "Pending reminders prevent changing preferences now."
            : es
              ? "Se supera el límite de recordatorios."
              : "The reminder limit was exceeded.",
        );
        return;
      }
      if (response.status === 400) {
        setMessage(es ? "Revisa los valores." : "Check the values.");
        return;
      }
      if (!response.ok) {
        setLoaded(false);
        setMessage(
          es
            ? "Servicio no disponible o resultado incierto. Vuelve a cargar las preferencias."
            : "Service unavailable or result uncertain. Reload the preferences.",
        );
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (!accept(data)) throw Error();
      setMessage(es ? "Preferencias guardadas." : "Preferences saved.");
    } catch {
      if (turn === generation.current) {
        setLoaded(false);
        setMessage(
          es
            ? "Resultado incierto. Vuelve a cargar las preferencias."
            : "Result uncertain. Reload the preferences.",
        );
      }
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  return (
    <section className="av-reminders">
      <h2>
        {es
          ? "Preferencias generales de recordatorios"
          : "General reminder preferences"}
      </h2>
      <p>
        {es
          ? "Se usan al crear recordatorios nuevos; no activan envíos ni modifican avisos existentes."
          : "Used when creating new reminders; they do not enable delivery or change existing reminders."}
      </p>
      <p hidden={active}>
        {es
          ? "Introduce hasta 20 intervalos únicos en milisegundos, separados por comas: de 60000 (1 minuto) a 31536000000 (365 días). Deja vacío para ninguno."
          : "Enter up to 20 unique offsets in milliseconds, separated by commas: from 60000 (1 minute) to 31536000000 (365 days). Leave empty for none."}
      </p>
      {message && <p role="status">{message}</p>}
      <button
        type="button"
        style={{ minHeight: 44 }}
        disabled={busy}
        onClick={() => void load()}
      >
        {es ? "Cargar preferencias" : "Load preferences"}
      </button>
      {loaded && (
        <>
          {active && (
            <label>
              {es ? "Anticipación" : "Advance notice"}
              <select
                value={
                  ["", "900000", "3600000", "86400000"].includes(value)
                    ? value
                    : "custom"
                }
                disabled={busy}
                onChange={(e) => {
                  if (e.target.value !== "custom") setValue(e.target.value);
                }}
              >
                <option value="">
                  {es ? "Sin recordatorio" : "No reminder"}
                </option>
                <option value="900000">
                  {es ? "15 minutos antes" : "15 minutes before"}
                </option>
                <option value="3600000">
                  {es ? "1 hora antes" : "1 hour before"}
                </option>
                <option value="86400000">
                  {es ? "1 día antes" : "1 day before"}
                </option>
                {!["", "900000", "3600000", "86400000"].includes(value) && (
                  <option value="custom">
                    {es ? "Personalizado" : "Custom"}
                  </option>
                )}
              </select>
            </label>
          )}
          <details open={!active}>
            <summary
              style={{
                minHeight: 44,
                paddingBlock: 10,
                boxSizing: "border-box",
              }}
            >
              {es ? "Intervalos personalizados" : "Custom offsets"}
            </summary>
            <label>
              {es ? "Intervalos en milisegundos" : "Offsets in milliseconds"}
              <input
                disabled={busy}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </label>
            <small>
              {es
                ? "Hasta 20 intervalos separados por comas, de 60 000 a 31 536 000 000 ms."
                : "Up to 20 comma-separated offsets from 60,000 to 31,536,000,000 ms."}
            </small>
          </details>
          <button
            className="primary"
            type="button"
            disabled={busy}
            onClick={() => void save()}
          >
            {es ? "Guardar preferencias" : "Save preferences"}
          </button>
        </>
      )}
    </section>
  );
}
