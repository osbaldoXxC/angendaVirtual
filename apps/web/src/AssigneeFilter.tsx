import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { getWithSession } from "./http";
import type { Locale } from "./messages";

type Link = { id: string; assistantId: string; role: "OWNER" | "ASSISTANT" };
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** Selection is a search filter. The server rechecks the assignment and link. */
export function AssigneeFilter({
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
    flight = useRef(false),
    unauthorized = useRef(onUnauthorized);
  unauthorized.current = onUnauthorized;
  const [items, setItems] = useState<Link[]>([]);
  const [owner, setOwner] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    setItems([]);
    setOwner("");
    setCursor(null);
    setLoaded(false);
    setError(false);
    flight.current = false;
    return () => {
      generation.current++;
    };
  }, []);
  async function load(next?: string) {
    if (flight.current || disabled) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    try {
      if (!next) {
        const own = await getWithSession("/api/v1/appointments/mine");
        if (turn !== generation.current) return;
        if (own.status === 401) {
          unauthorized.current();
          return;
        }
        if (!own.ok) throw Error();
        const identity = await own.json();
        if (turn !== generation.current) return;
        if (
          !identity ||
          typeof identity.ownerId !== "string" ||
          !uuid.test(identity.ownerId)
        )
          throw Error();
        setOwner(identity.ownerId.toLowerCase());
      }
      const path = next
        ? `/api/v1/assistant-links/page/${encodeURIComponent(next)}`
        : "/api/v1/assistant-links/";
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
          (item: Link) =>
            item &&
            typeof item.id === "string" &&
            uuid.test(item.id) &&
            typeof item.assistantId === "string" &&
            uuid.test(item.assistantId) &&
            (item.role === "OWNER" || item.role === "ASSISTANT"),
        )
      )
        throw Error();
      const own: Link[] = data.items.filter(
        (item: Link) => item.role === "OWNER",
      );
      setItems((old) => (next ? [...old, ...own] : own));
      setCursor(data.nextCursor);
      setLoaded(true);
    } catch {
      if (turn === generation.current) {
        setItems([]);
        setOwner("");
        setCursor(null);
        setLoaded(false);
        setError(true);
      }
    } finally {
      if (turn === generation.current) {
        flight.current = false;
        setBusy(false);
      }
    }
  }
  return (
    <fieldset disabled={disabled || busy}>
      <legend>{es ? "Filtrar por responsable" : "Filter by assignee"}</legend>
      {busy && <LoadingSkeleton shape="field" locale={locale} />}
      <button type="button" onClick={() => void load()}>
        {es ? "Cargar responsables disponibles" : "Load available assignees"}
      </button>
      {error && (
        <p role="alert">
          {es
            ? "No se pudieron cargar los responsables."
            : "Could not load assignees."}
        </p>
      )}
      {owner && (
        <button
          type="button"
          aria-pressed={selected.toLowerCase() === owner}
          onClick={() => onChange(owner)}
        >
          {es ? "Yo" : "Me"}
        </button>
      )}
      {loaded && !items.length && !cursor && (
        <p>
          {es ? "No hay colaboradores activos." : "No active collaborators."}
        </p>
      )}
      {items.map((item) => (
        <button
          type="button"
          key={item.id}
          aria-pressed={
            selected.toLowerCase() === item.assistantId.toLowerCase()
          }
          onClick={() => onChange(item.assistantId)}
        >
          {item.assistantId}
        </button>
      ))}
      {cursor && (
        <button type="button" onClick={() => void load(cursor)}>
          {es ? "Más colaboradores" : "More collaborators"}
        </button>
      )}
      {selected && (
        <button type="button" onClick={() => onChange("")}>
          {es ? "Quitar filtro de responsable" : "Clear assignee filter"}
        </button>
      )}
    </fieldset>
  );
}
