import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { post } from "./http";
import type { Locale } from "./messages";
import { CivilAvailability } from "./CivilAvailability";

type Interval = { startsAt: string; endsAt: string };
const instant =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function Availability({
  locale,
  onUnauthorized,
}: {
  locale: Locale;
  onUnauthorized(): void;
}) {
  const es = locale === "es-MX";
  const [owner, setOwner] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [intervals, setIntervals] = useState<Interval[]>([]);
  const [coverage, setCoverage] = useState<"complete" | "incomplete" | null>(
    null,
  );
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function consult() {
    if (flight.current) return;
    setIntervals([]);
    setCoverage(null);
    setMessage("");
    if (
      !uuid.test(owner) ||
      !instant.test(start) ||
      !instant.test(end) ||
      !Number.isFinite(Date.parse(start)) ||
      !Number.isFinite(Date.parse(end)) ||
      Date.parse(start) >= Date.parse(end)
    ) {
      setMessage(
        es
          ? "Revisa el identificador y el rango con desplazamiento explícito."
          : "Check the identifier and range with an explicit offset.",
      );
      return;
    }
    flight.current = true;
    setBusy(true);
    const turn = generation.current;
    try {
      const response = await post(`/api/v1/availability/${owner}`, {
        startsAt: start,
        endsAt: end,
      });
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 404) {
        setMessage(
          es ? "El vínculo no está disponible." : "The link is unavailable.",
        );
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.intervals) ||
        (data.coverage !== "complete" && data.coverage !== "incomplete") ||
        !data.intervals.every(
          (x: Interval) =>
            typeof x.startsAt === "string" &&
            typeof x.endsAt === "string" &&
            instant.test(x.startsAt) &&
            instant.test(x.endsAt) &&
            Number.isFinite(Date.parse(x.startsAt)) &&
            Date.parse(x.startsAt) < Date.parse(x.endsAt),
        )
      )
        throw Error();
      setIntervals(
        data.intervals.map((x: Interval) => ({
          startsAt: x.startsAt,
          endsAt: x.endsAt,
        })),
      );
      setCoverage(data.coverage);
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "No se pudo consultar la disponibilidad."
            : "Could not check availability.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  return (
    <section>
      {owner && (
        <CivilAvailability
          key={owner}
          locale={locale}
          ownerId={owner}
          onUnauthorized={onUnauthorized}
        />
      )}
      <h2>
        {es
          ? "Disponibilidad de propietario vinculado"
          : "Linked owner's availability"}
      </h2>
      <p>
        {es
          ? "Introduce el identificador y un rango con zona explícita: AAAA-MM-DDTHH:MM:SSZ o con ±HH:MM."
          : "Enter the identifier and a range with an explicit offset: YYYY-MM-DDTHH:MM:SSZ or ±HH:MM."}
      </p>
      {message && <p role="alert">{message}</p>}
      <fieldset disabled={busy}>
        <label>
          {es ? "Identificador del propietario" : "Owner identifier"}
          <input
            value={owner}
            onChange={(e) => {
              setOwner(e.target.value);
              setCoverage(null);
              setIntervals([]);
            }}
          />
        </label>
        <label>
          {es ? "Inicio" : "Start"}
          <input
            value={start}
            onChange={(e) => {
              setStart(e.target.value);
              setCoverage(null);
              setIntervals([]);
            }}
          />
        </label>
        <label>
          {es ? "Fin" : "End"}
          <input
            value={end}
            onChange={(e) => {
              setEnd(e.target.value);
              setCoverage(null);
              setIntervals([]);
            }}
          />
        </label>
        <button type="button" onClick={() => void consult()}>
          {busy
            ? es
              ? "Consultando…"
              : "Checking…"
            : es
              ? "Consultar"
              : "Check"}
        </button>
      </fieldset>
      {busy && <LoadingSkeleton shape="list" locale={locale} />}
      {coverage && (
        <>
          <p role="status">
            {coverage === "incomplete"
              ? es
                ? "Cobertura incompleta: este resultado no garantiza disponibilidad."
                : "Coverage is incomplete: this result does not guarantee availability."
              : es
                ? "Cobertura completa para el rango consultado."
                : "Complete coverage for the requested range."}
          </p>
          <p>{es ? "Intervalos ocupados" : "Busy intervals"}</p>
          {!intervals.length && (
            <p>
              {es
                ? "No se devolvieron intervalos."
                : "No intervals were returned."}
            </p>
          )}
          <ul>
            {intervals.map((item, i) => (
              <li key={`${item.startsAt}-${item.endsAt}-${i}`}>
                {item.startsAt} – {item.endsAt}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
