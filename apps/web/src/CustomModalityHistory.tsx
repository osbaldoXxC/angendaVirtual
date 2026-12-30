import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { getWithSession } from "./http";
import type { Locale } from "./messages";
type Item = {
  version: number;
  actorId: string;
  operation: string;
  occurredAt: string;
  name: string;
};
type Retired = { id: string; name: string; retiredAt: string };
export function CustomModalityHistory({
  locale,
  onUnauthorized,
}: {
  locale: Locale;
  onUnauthorized(): void;
}) {
  const es = locale === "es-MX";
  const [retired, setRetired] = useState<Retired[]>([]);
  const [retiredCursor, setRetiredCursor] = useState<string | null>(null);
  const [retiredLoaded, setRetiredLoaded] = useState(false);
  const [id, setId] = useState("");
  const [active, setActive] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const flight = useRef(false),
    generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function loadRetired(next?: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    try {
      const response = await getWithSession(
        `/api/v1/custom-modalities/me/retired${next ? `/page/${encodeURIComponent(next)}` : ""}`,
      );
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.items) ||
        !(data.nextCursor === null || typeof data.nextCursor === "string") ||
        !data.items.every(
          (x: Retired) =>
            typeof x.id === "string" &&
            typeof x.name === "string" &&
            typeof x.retiredAt === "string" &&
            Number.isFinite(Date.parse(x.retiredAt)),
        )
      )
        throw Error();
      setRetired((old) => (next ? [...old, ...data.items] : data.items));
      setRetiredCursor(data.nextCursor);
      setRetiredLoaded(true);
    } catch {
      if (turn === generation.current) setError(true);
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function load(target: string, next?: number) {
    if (flight.current || !target.trim()) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    try {
      const response = await getWithSession(
        `/api/v1/custom-modalities/me/${encodeURIComponent(target)}/history${next ? `/page/${next}` : ""}`,
      );
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.items) ||
        !(data.nextCursor === null || Number.isInteger(data.nextCursor)) ||
        !data.items.every(
          (x: Item) =>
            Number.isInteger(x.version) &&
            typeof x.actorId === "string" &&
            typeof x.operation === "string" &&
            typeof x.name === "string" &&
            typeof x.occurredAt === "string" &&
            Number.isFinite(Date.parse(x.occurredAt)),
        )
      )
        throw Error();
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
      setActive(target);
    } catch {
      if (turn === generation.current) {
        setItems([]);
        setCursor(null);
        setError(true);
      }
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  return (
    <section>
      <h3>{es ? "Historial de modalidad propia" : "Own modality history"}</h3>
      {busy && <LoadingSkeleton shape="list" locale={locale} />}
      <button type="button" disabled={busy} onClick={() => void loadRetired()}>
        {es ? "Consultar retiradas" : "Load retired"}
      </button>
      {retiredLoaded && !retired.length && (
        <p>{es ? "No hay modalidades retiradas." : "No retired modalities."}</p>
      )}
      <ul>
        {retired.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setId(item.id);
                setItems([]);
                setCursor(null);
                void load(item.id);
              }}
            >
              {item.name}
            </button>{" "}
            ·{" "}
            {new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(
              new Date(item.retiredAt),
            )}
          </li>
        ))}
      </ul>
      {retiredCursor && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void loadRetired(retiredCursor)}
        >
          {es ? "Más retiradas" : "More retired"}
        </button>
      )}
      <label>
        {es ? "Identificador" : "Identifier"}
        <input
          value={id}
          disabled={busy}
          onChange={(e) => {
            setId(e.target.value);
            setItems([]);
            setCursor(null);
            setActive("");
          }}
        />
      </label>
      <button
        type="button"
        disabled={busy}
        onClick={() => void load(id.trim())}
      >
        {es ? "Consultar historial" : "Load history"}
      </button>
      {error && (
        <p role="alert">
          {es
            ? "No se pudo consultar el historial."
            : "Could not load history."}
        </p>
      )}
      <ul>
        {items.map((item) => (
          <li key={item.version}>
            {item.name} · {item.operation} ·{" "}
            {new Intl.DateTimeFormat(locale, {
              dateStyle: "medium",
              timeStyle: "short",
            }).format(new Date(item.occurredAt))}{" "}
            · {item.actorId}
          </li>
        ))}
      </ul>
      {cursor !== null && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void load(active, cursor)}
        >
          {es ? "Cargar más" : "Load more"}
        </button>
      )}
    </section>
  );
}
