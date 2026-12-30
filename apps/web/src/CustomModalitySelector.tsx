import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { getWithSession } from "./http";
import type { Locale } from "./messages";
type Item = { id: string; name: string };
export function CustomModalitySelector({
  locale,
  ownerId,
  selected,
  onChange,
  disabled,
  onUnauthorized,
}: {
  locale: Locale;
  ownerId?: string;
  selected: string;
  onChange(id: string): void;
  disabled: boolean;
  onUnauthorized(): void;
}) {
  const es = locale === "es-MX";
  const [items, setItems] = useState<Item[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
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
  async function load(next?: string) {
    if (flight.current || disabled) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    try {
      const response = await getWithSession(
        `/api/v1/custom-modalities/${encodeURIComponent(ownerId || "me")}${next ? `/page/${encodeURIComponent(next)}` : ""}`,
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
          (x: Item) => typeof x.id === "string" && typeof x.name === "string",
        )
      )
        throw Error();
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
    } catch {
      if (turn === generation.current) setError(true);
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  return (
    <fieldset disabled={disabled || busy}>
      <legend>{es ? "Modalidad personalizada" : "Custom modality"}</legend>
      {busy && <LoadingSkeleton shape="field" locale={locale} />}
      <button type="button" onClick={() => void load()}>
        {es ? "Cargar modalidades" : "Load modalities"}
      </button>
      {error && (
        <p role="alert">
          {es
            ? "No se pudo cargar el catálogo."
            : "Could not load the catalog."}
        </p>
      )}
      {items.map((item) => (
        <label key={item.id}>
          <input
            type="radio"
            checked={selected === item.id}
            onChange={() => onChange(item.id)}
          />
          {item.name}
        </label>
      ))}
      {selected && !items.some((item) => item.id === selected) && (
        <p>
          {es
            ? "Se conserva la modalidad existente."
            : "The existing modality is preserved."}
        </p>
      )}
      {cursor && (
        <button type="button" onClick={() => void load(cursor)}>
          {es ? "Cargar más" : "Load more"}
        </button>
      )}
    </fieldset>
  );
}
