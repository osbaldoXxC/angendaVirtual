import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { getWithSession } from "./http";
import type { Locale } from "./messages";

type Category = { id: string; name: string; color: string };
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** Selection is a filter only; the search endpoint revalidates ownership. */
export function CategoryFilter({
  locale,
  selected,
  onChange,
  disabled,
  onUnauthorized,
}: {
  locale: Locale;
  selected: string;
  onChange(id: string): void;
  disabled: boolean;
  onUnauthorized(): void;
}) {
  const es = locale === "es-MX",
    generation = useRef(0),
    inFlight = useRef(false),
    unauthorized = useRef(onUnauthorized);
  unauthorized.current = onUnauthorized;
  const [items, setItems] = useState<Category[]>([]),
    [cursor, setCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  useEffect(() => {
    setItems([]);
    setCursor(null);
    setLoaded(false);
    setError(false);
    inFlight.current = false;
    return () => {
      generation.current++;
    };
  }, []);
  async function load(next?: string) {
    if (inFlight.current || disabled) return;
    inFlight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    try {
      const path = next
        ? `/api/v1/categories/page/${encodeURIComponent(next)}`
        : "/api/v1/categories/";
      const response = await getWithSession(path);
      if (turn !== generation.current) return;
      if (response.status === 401) {
        unauthorized.current();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.items) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
        ) ||
        !data.items.every(
          (item: Category) =>
            item &&
            typeof item.id === "string" &&
            uuid.test(item.id) &&
            typeof item.name === "string" &&
            typeof item.color === "string",
        )
      )
        throw Error();
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
      setLoaded(true);
    } catch {
      if (turn === generation.current) setError(true);
    } finally {
      if (turn === generation.current) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }
  return (
    <fieldset disabled={disabled || busy}>
      <legend>
        {es ? "Filtrar por categoría activa" : "Filter by active category"}
      </legend>
      {busy && <LoadingSkeleton shape="field" locale={locale} />}
      <p>
        {es
          ? "Para una categoría retirada, usa su identificador en el campo de búsqueda."
          : "For a retired category, enter its identifier in the search field."}
      </p>
      <button type="button" onClick={() => void load()}>
        {es ? "Cargar categorías" : "Load categories"}
      </button>
      {error && (
        <p role="alert">
          {es ? "No se pudo cargar el catálogo." : "Could not load categories."}
        </p>
      )}
      {loaded && !items.length && (
        <p>{es ? "No hay categorías activas." : "No active categories."}</p>
      )}
      {items.map((item) => (
        <button
          type="button"
          key={item.id}
          aria-pressed={selected.toLowerCase() === item.id.toLowerCase()}
          onClick={() => onChange(item.id)}
        >
          {item.name} · {item.color}
        </button>
      ))}
      {cursor && (
        <button type="button" onClick={() => void load(cursor)}>
          {es ? "Más categorías" : "More categories"}
        </button>
      )}
      {selected && (
        <button type="button" onClick={() => onChange("")}>
          {es ? "Quitar filtro de categoría" : "Clear category filter"}
        </button>
      )}
    </fieldset>
  );
}
