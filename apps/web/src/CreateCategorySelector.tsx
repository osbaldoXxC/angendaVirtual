import { useEffect, useRef, useState } from "react";
import { getWithSession } from "./http";
import type { Locale } from "./messages";

type Category = { id: string; name: string; color: string };
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function CreateCategorySelector({
  locale,
  ownerId,
  selected,
  onChange,
  disabled,
  preserveSelection = false,
  onUnauthorized,
}: {
  locale: Locale;
  ownerId?: string;
  selected: string[];
  onChange(ids: string[]): void;
  disabled: boolean;
  preserveSelection?: boolean;
  onUnauthorized(): void;
}) {
  const es = locale === "es-MX";
  const [items, setItems] = useState<Category[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function load(next?: string) {
    if (flight.current || disabled) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    if (!next) {
      setItems([]);
      setCursor(null);
      setLoaded(false);
      if (!preserveSelection) onChange([]);
    }
    const turn = generation.current;
    try {
      const base = ownerId
        ? `/api/v1/categories/owner/${encodeURIComponent(ownerId)}`
        : "/api/v1/categories";
      const response = await getWithSession(
        next
          ? `${base}/page/${encodeURIComponent(next)}`
          : ownerId
            ? base
            : `${base}/`,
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
        !data.items.every(
          (x: Category) =>
            typeof x.id === "string" &&
            uuid.test(x.id) &&
            typeof x.name === "string" &&
            typeof x.color === "string",
        ) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
        )
      )
        throw Error();
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
      setLoaded(true);
    } catch {
      if (turn === generation.current) setError(true);
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  function toggle(id: string) {
    if (disabled || busy) return;
    if (selected.includes(id)) onChange(selected.filter((x) => x !== id));
    else if (selected.length < 10) onChange([...selected, id]);
  }
  return (
    <fieldset disabled={disabled || busy}>
      <legend>
        {es
          ? ownerId
            ? "Categorías del propietario (máximo 10)"
            : "Categorías propias opcionales (máximo 10)"
          : ownerId
            ? "Owner categories (up to 10)"
            : "Optional own categories (up to 10)"}
      </legend>
      <button type="button" onClick={() => void load()}>
        {es ? "Cargar categorías" : "Load categories"}
      </button>
      {error && (
        <p role="alert">
          {es
            ? "No se pudo cargar el catálogo."
            : "Could not load the catalog."}
        </p>
      )}
      {loaded && !items.length && (
        <p>{es ? "No hay categorías." : "No categories."}</p>
      )}
      {items.map((item) => (
        <label key={item.id}>
          <input
            type="checkbox"
            checked={selected.includes(item.id)}
            disabled={!selected.includes(item.id) && selected.length >= 10}
            onChange={() => toggle(item.id)}
          />
          {item.name} · {item.color}
        </label>
      ))}
      {cursor && (
        <button type="button" onClick={() => void load(cursor)}>
          {es ? "Más categorías" : "More categories"}
        </button>
      )}
    </fieldset>
  );
}
