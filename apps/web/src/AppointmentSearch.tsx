import { LoadingSkeleton } from "./LoadingSkeleton";
import {
  validRecurrenceReference,
  type RecurrenceReference,
} from "./recurrence-reference";
import { AssigneeFilter } from "./AssigneeFilter";
import { CategoryFilter } from "./CategoryFilter";
import { CivilCalendarDetail } from "./CivilCalendarDetail";
import { useEffect, useRef, useState } from "react";
import { postReadWithSession } from "./http";
import type { Locale } from "./messages";

type Query = {
  type: "TIMED" | "DATE_ONLY" | "ALL_DAY";
  text?: string;
  categoryId?: string;
  assigneeId?: string;
  priority?: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  maxEdits?: 0 | 1 | 2;
};
type Result = {
  id: string;
  type: Query["type"];
  title: string;
  startsAt?: string;
  endsAt?: string | null;
  cancelledAt?: string | null;
  completedAt?: string | null;
  priority?: string;
  startDate?: string;
  endDate?: string;
  version: number;
  recurrence?: RecurrenceReference | null;
};
export function AppointmentSearch({
  locale,
  onUnauthorized,
  onOpenTimed,
  openDisabled,
}: {
  locale: Locale;
  onUnauthorized(): void;
  onOpenTimed(id: string): void;
  openDisabled: boolean;
}) {
  const [civilId, setCivilId] = useState<string | null>(null);
  const [civilPending, setCivilPending] = useState(false);
  const es = locale === "es-MX";
  const [type, setType] = useState<Query["type"]>("TIMED");
  const [tolerant, setTolerant] = useState(false);
  const [maxEdits, setMaxEdits] = useState<0 | 1 | 2>(0);
  const [text, setText] = useState("");
  const [category, setCategory] = useState("");
  const [assignee, setAssignee] = useState("");
  const [active, setActive] = useState<Query | null>(null);
  const [items, setItems] = useState<Result[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const flight = useRef(false);
  const generation = useRef(0);
  const [priority, setPriority] = useState<
    "" | "LOW" | "NORMAL" | "HIGH" | "URGENT"
  >("");
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function search(query: Query, next?: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError("");
    const turn = generation.current;
    try {
      const response = await postReadWithSession(
        query.maxEdits === undefined
          ? "/api/v1/appointment-search/"
          : "/api/v1/appointment-search/tolerant/",
        { ...query, ...(next ? { cursor: next } : {}) },
      );
      if (turn !== generation.current) return;
      if ([401, 403, 404].includes(response.status)) {
        resetResults();
        setCivilId(null);
        setCivilPending(false);
        if (response.status === 401) onUnauthorized();
        else
          setError(
            es
              ? "Esta búsqueda ya no está disponible. Vuelve a buscar."
              : "This search is no longer available. Search again.",
          );
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.items) ||
        !(data.nextCursor === null || typeof data.nextCursor === "string") ||
        !data.items.every(
          (x: Result) =>
            typeof x.id === "string" &&
            typeof x.title === "string" &&
            x.type === query.type &&
            (x.type === "TIMED"
              ? x.recurrence === undefined
              : validRecurrenceReference(x.recurrence)) &&
            Number.isInteger(x.version) &&
            (x.type === "TIMED"
              ? typeof x.startsAt === "string" &&
                Number.isFinite(Date.parse(x.startsAt))
              : typeof x.startDate === "string" &&
                /^\d{4}-\d{2}-\d{2}$/.test(x.startDate) &&
                (x.type !== "ALL_DAY" ||
                  (typeof x.endDate === "string" &&
                    /^\d{4}-\d{2}-\d{2}$/.test(x.endDate)))),
        )
      )
        throw Error();
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
      setActive(query);
      setLoaded(true);
    } catch {
      if (turn === generation.current)
        setError(
          es
            ? "No se pudo completar la búsqueda. Revisa los filtros o inténtalo de nuevo."
            : "The search could not be completed. Check the filters or try again.",
        );
    } finally {
      if (turn === generation.current) {
        flight.current = false;
        setBusy(false);
      }
    }
  }
  function resetResults() {
    generation.current++;
    flight.current = false;
    setBusy(false);
    setItems([]);
    setCursor(null);
    setActive(null);
    setLoaded(false);
    setError("");
  }
  function submit() {
    const query: Query = {
      type,
      ...(tolerant ? { maxEdits } : {}),
      ...(priority ? { priority } : {}),
      ...(text.trim() ? { text: text.trim() } : {}),
      ...(category.trim() ? { categoryId: category.trim() } : {}),
      ...(type === "TIMED" && assignee.trim()
        ? { assigneeId: assignee.trim() }
        : {}),
    };
    if (
      (tolerant && (!query.text || !/[\p{L}\p{N}]/u.test(query.text))) ||
      (type !== "TIMED" &&
        !query.text &&
        !query.categoryId &&
        !query.priority) ||
      (type === "TIMED" &&
        !query.text &&
        !query.categoryId &&
        !query.assigneeId &&
        !query.priority) ||
      (query.text && query.text.length > 256)
    ) {
      setError(
        es
          ? "La búsqueda tolerante requiere texto con letras o números. La literal admite texto, categoría o prioridad; para citas con hora también admite responsable."
          : "Tolerant search requires text containing letters or numbers. Literal search accepts text, a category or priority; timed appointments also accept an assignee.",
      );
      return;
    }
    setItems([]);
    setCursor(null);
    setLoaded(false);
    void search(query);
  }
  return (
    <section>
      <h2>{es ? "Buscar citas propias" : "Search your appointments"}</h2>
      <p>
        {es
          ? "La búsqueda literal busca texto en título, motivo, lugar o nombres de categorías. La tolerante ignora acentos y mayúsculas y permite la distancia elegida; no interpreta fechas. Una página vacía puede tener continuación."
          : "Literal search matches text in title, reason, place, or category names. Tolerant search ignores accents and case and uses the chosen distance; it does not interpret dates. An empty page can have a continuation."}
      </p>
      {error && <p role="alert">{error}</p>}
      <fieldset disabled={busy || civilPending}>
        <label>
          {es ? "Modo de búsqueda" : "Search mode"}
          <select
            value={tolerant ? "tolerant" : "literal"}
            onChange={(e) => {
              setTolerant(e.target.value === "tolerant");
              resetResults();
            }}
          >
            <option value="literal">{es ? "Literal" : "Literal"}</option>
            <option value="tolerant">{es ? "Tolerante" : "Tolerant"}</option>
          </select>
        </label>
        {tolerant && (
          <label>
            {es ? "Máximo de errores por palabra" : "Maximum edits per word"}
            <select
              value={maxEdits}
              onChange={(e) => {
                setMaxEdits(Number(e.target.value) as 0 | 1 | 2);
                resetResults();
              }}
            >
              <option value={0}>0</option>
              <option value={1}>1</option>
              <option value={2}>2</option>
            </select>
          </label>
        )}
        <label>
          {es ? "Tipo" : "Type"}
          <select
            value={type}
            onChange={(e) => {
              setType(e.target.value as Query["type"]);
              resetResults();
            }}
          >
            <option value="TIMED">{es ? "Con hora" : "Timed"}</option>
            <option value="DATE_ONLY">{es ? "Solo fecha" : "Date only"}</option>
            <option value="ALL_DAY">{es ? "Todo el día" : "All day"}</option>
          </select>
        </label>
        <label>
          {es ? "Texto" : "Text"}
          <input
            maxLength={256}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              resetResults();
            }}
          />
        </label>
        <details className="av-search-more">
          <summary>
            {es ? "Más filtros" : "More filters"} ·{" "}
            {es
              ? "Categoría, responsable y prioridad"
              : "Category, assignee and priority"}
            {(category || (type === "TIMED" && assignee) || priority) && (
              <strong>{es ? " · Activos" : " · Active"}</strong>
            )}
          </summary>
          <div>
            {" "}
            {
              <CategoryFilter
                locale={locale}
                selected={category}
                onChange={(value) => {
                  setCategory(value);
                  resetResults();
                }}
                disabled={busy || civilPending}
                onUnauthorized={onUnauthorized}
              />
            }
            {
              <label>
                {es
                  ? "Identificador de categoría (opcional)"
                  : "Category identifier (optional)"}
                <input
                  value={category}
                  onChange={(e) => {
                    setCategory(e.target.value);
                    resetResults();
                  }}
                />
              </label>
            }
            {type === "TIMED" && (
              <AssigneeFilter
                locale={locale}
                selected={assignee}
                onChange={(value) => {
                  setAssignee(value);
                  resetResults();
                }}
                disabled={busy || civilPending}
                onUnauthorized={onUnauthorized}
              />
            )}
            {type === "TIMED" && (
              <label>
                {es
                  ? "Identificador de responsable vigente (opcional)"
                  : "Active assignee identifier (optional)"}
                <input
                  value={assignee}
                  onChange={(e) => {
                    setAssignee(e.target.value);
                    resetResults();
                  }}
                />
              </label>
            )}
            <label>
              {es ? "Prioridad" : "Priority"}
              <select
                value={priority}
                onChange={(e) => {
                  setPriority(e.target.value as typeof priority);
                  resetResults();
                }}
              >
                <option value="">{es ? "Todas" : "All"}</option>
                <option value="LOW">{es ? "Baja" : "Low"}</option>
                <option value="NORMAL">Normal</option>
                <option value="HIGH">{es ? "Alta" : "High"}</option>
                <option value="URGENT">{es ? "Urgente" : "Urgent"}</option>
              </select>
            </label>
          </div>
        </details>
        <button type="button" className="primary" onClick={submit}>
          {es ? "Buscar" : "Search"}
        </button>
      </fieldset>
      {busy && <LoadingSkeleton shape="list" locale={locale} />}
      {loaded && !items.length && (
        <p>
          {cursor
            ? es
              ? "Sin coincidencias aún; hay más páginas."
              : "No matches yet; more pages remain."
            : es
              ? "Sin resultados."
              : "No results."}
        </p>
      )}
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              disabled={openDisabled || civilPending}
              onClick={() => {
                if (item.type === "TIMED") onOpenTimed(item.id);
                else setCivilId(item.id);
              }}
            >
              {item.title}
            </button>
            {item.priority === "URGENT"
              ? es
                ? " · Urgente"
                : " · Urgent"
              : ""}
            {item.cancelledAt ? (es ? " · Cancelada" : " · Cancelled") : ""}
            {item.completedAt ? (es ? " · Realizada" : " · Completed") : ""}
            {item.recurrence
              ? (es ? " · Ocurrencia de serie " : " · Series occurrence ") +
                (item.recurrence.ordinal + 1)
              : ""}{" "}
            ·{" "}
            {item.type === "TIMED" ? (
              <>
                {new Intl.DateTimeFormat(locale, {
                  dateStyle: "medium",
                  timeStyle: "short",
                  hour12: true,
                }).format(new Date(item.startsAt!))}
              </>
            ) : (
              <>
                {item.type === "ALL_DAY"
                  ? es
                    ? "Todo el día"
                    : "All day"
                  : es
                    ? "Solo fecha"
                    : "Date only"}{" "}
                · {item.startDate}
                {item.endDate
                  ? ` – ${item.endDate} (${es ? "fin exclusivo" : "exclusive end"})`
                  : ""}
              </>
            )}{" "}
            · {item.id} · {es ? "Revisión" : "Revision"} {item.version}
          </li>
        ))}
      </ul>
      {cursor && active && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void search(active, cursor)}
        >
          {es ? "Cargar más" : "Load more"}
        </button>
      )}
      {civilId && (
        <CivilCalendarDetail
          key={civilId}
          locale={locale}
          appointmentId={civilId}
          onClose={() => {
            if (!civilPending) setCivilId(null);
          }}
          onUnauthorized={onUnauthorized}
          onPendingChange={setCivilPending}
          onChanged={() => {
            resetResults();
          }}
        />
      )}
    </section>
  );
}
