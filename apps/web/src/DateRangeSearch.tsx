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

type Kind = "TIMED" | "DATE_ONLY" | "ALL_DAY";
type Query = {
  type: Kind;
  rangeStart?: string;
  rangeEnd?: string;
  startDate?: string;
  endDate?: string;
  text?: string;
  categoryId?: string;
  assigneeId?: string;
  priority?: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  maxEdits?: 0 | 1 | 2;
};
type Item = {
  id: string;
  title: string;
  startsAt?: string;
  endsAt?: string | null;
  startDate?: string;
  endDate?: string | null;
  cancelledAt?: string | null;
  completedAt?: string | null;
  priority?: string;
  recurrence?: RecurrenceReference | null;
};

/** Bounds are supplied by the user; no time or timezone is inferred for civil dates. */
export function DateRangeSearch({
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
  const es = locale === "es-MX",
    turn = useRef(0),
    flight = useRef(false);
  const [kind, setKind] = useState<Kind>("TIMED");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [tolerant, setTolerant] = useState(false);
  const [maxEdits, setMaxEdits] = useState<0 | 1 | 2>(1);
  const [text, setText] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [query, setQuery] = useState<Query | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [priority, setPriority] = useState<
    "" | "LOW" | "NORMAL" | "HIGH" | "URGENT"
  >("");
  useEffect(
    () => () => {
      turn.current++;
    },
    [],
  );
  function clear() {
    turn.current++;
    flight.current = false;
    setBusy(false);
    setQuery(null);
    setItems([]);
    setCursor(null);
    setMessage("");
  }
  async function load(value: Query, next?: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const generation = turn.current;
    try {
      const response = await postReadWithSession(
        value.maxEdits === undefined
          ? "/api/v1/appointment-search/"
          : "/api/v1/appointment-search/tolerant/",
        { ...value, ...(next ? { cursor: next } : {}) },
      );
      if (turn.current !== generation) return;
      if (response.status === 401) {
        clear();
        onUnauthorized();
        return;
      }
      if (!response.ok) throw new Error();
      const data: unknown = await response.json();
      if (turn.current !== generation) return;
      if (
        !data ||
        typeof data !== "object" ||
        !("items" in data) ||
        !Array.isArray(data.items) ||
        !("nextCursor" in data) ||
        !(data.nextCursor === null || typeof data.nextCursor === "string") ||
        !data.items.every((item: unknown) => {
          if (
            !item ||
            typeof item !== "object" ||
            !("id" in item) ||
            typeof item.id !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
              item.id,
            ) ||
            !("title" in item) ||
            typeof item.title !== "string" ||
            !("type" in item) ||
            item.type !== value.type
          )
            return false;
          if (
            value.type !== "TIMED" &&
            (!("recurrence" in item) ||
              !validRecurrenceReference(item.recurrence))
          )
            return false;
          if (value.type === "TIMED")
            return (
              "startsAt" in item &&
              typeof item.startsAt === "string" &&
              Number.isFinite(Date.parse(item.startsAt)) &&
              "endsAt" in item &&
              (item.endsAt === null ||
                (typeof item.endsAt === "string" &&
                  Number.isFinite(Date.parse(item.endsAt))))
            );
          return (
            "startDate" in item &&
            typeof item.startDate === "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(item.startDate) &&
            (value.type !== "ALL_DAY" ||
              ("endDate" in item &&
                typeof item.endDate === "string" &&
                /^\d{4}-\d{2}-\d{2}$/.test(item.endDate)))
          );
        })
      )
        throw new Error();
      const resultItems = data.items as Item[];
      setItems((old) => (next ? [...old, ...resultItems] : resultItems));
      setCursor(data.nextCursor as string | null);
      setQuery(value);
      if (!data.items.length && !next)
        setMessage(
          data.nextCursor
            ? es
              ? "Sin coincidencias aún; hay más páginas."
              : "No matches yet; more pages remain."
            : es
              ? "Sin resultados en este rango."
              : "No results in this range.",
        );
    } catch {
      if (turn.current === generation) {
        setItems([]);
        setCursor(null);
        setMessage(
          es
            ? "No se pudo consultar el rango."
            : "Could not search this range.",
        );
      }
    } finally {
      if (turn.current === generation) {
        flight.current = false;
        setBusy(false);
      }
    }
  }
  function submit() {
    if (flight.current) return;
    const a = start.trim(),
      b = end.trim();
    if (
      !a ||
      !b ||
      (kind === "TIMED"
        ? !/T.*(?:Z|[+-]\d\d:\d\d)$/.test(a) ||
          !/T.*(?:Z|[+-]\d\d:\d\d)$/.test(b) ||
          !Number.isFinite(Date.parse(a)) ||
          !Number.isFinite(Date.parse(b)) ||
          Date.parse(a) >= Date.parse(b)
        : !/^\d{4}-\d\d-\d\d$/.test(a) ||
          !/^\d{4}-\d\d-\d\d$/.test(b) ||
          a >= b)
    ) {
      setMessage(
        es
          ? "Introduce ambos límites válidos; el final debe ser posterior."
          : "Enter valid bounds with the end after the start.",
      );
      return;
    }
    const searchText = text.trim(),
      category = categoryId.trim(),
      assignee = assigneeId.trim();
    if (
      (tolerant && (!searchText || !/[\p{L}\p{N}]/u.test(searchText))) ||
      searchText.length > 256 ||
      (category &&
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          category,
        )) ||
      (kind === "TIMED" &&
        assignee &&
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          assignee,
        ))
    ) {
      setMessage(
        es
          ? "Revisa el texto y los identificadores."
          : "Check the text and identifiers.",
      );
      return;
    }
    const filters = {
      ...(priority ? { priority } : {}),
      ...(searchText ? { text: searchText } : {}),
      ...(tolerant ? { maxEdits } : {}),
      ...(category ? { categoryId: category } : {}),
    };
    clear();
    const value: Query =
      kind === "TIMED"
        ? {
            type: kind,
            rangeStart: a,
            rangeEnd: b,
            ...filters,
            ...(assignee ? { assigneeId: assignee } : {}),
          }
        : { type: kind, startDate: a, endDate: b, ...filters };
    void load(value);
  }
  return (
    <section>
      <h2>{es ? "Buscar por rango" : "Search by range"}</h2>
      <p>
        {es
          ? "El inicio está incluido y el final excluido. Las fechas civiles no tienen hora."
          : "The start is inclusive and the end is exclusive. Civil dates have no time."}
      </p>
      <fieldset disabled={busy || civilPending}>
        <label>
          {es ? "Tipo" : "Type"}
          <select
            value={kind}
            onChange={(event) => {
              clear();
              setKind(event.target.value as Kind);
              setStart("");
              setEnd("");
            }}
          >
            <option value="TIMED">{es ? "Con hora" : "Timed"}</option>
            <option value="DATE_ONLY">{es ? "Solo fecha" : "Date only"}</option>
            <option value="ALL_DAY">{es ? "Todo el día" : "All day"}</option>
          </select>
        </label>
        <label>
          {es ? "Inicio" : "Start"}
          <input
            value={start}
            placeholder={
              kind === "TIMED" ? "2026-01-01T10:00:00-06:00" : "YYYY-MM-DD"
            }
            onChange={(event) => {
              clear();
              setStart(event.target.value);
            }}
          />
        </label>
        <label>
          {es ? "Final exclusivo" : "Exclusive end"}
          <input
            value={end}
            placeholder={
              kind === "TIMED" ? "2026-01-02T10:00:00-06:00" : "YYYY-MM-DD"
            }
            onChange={(event) => {
              clear();
              setEnd(event.target.value);
            }}
          />
        </label>
        <label>
          {es ? "Modo de texto" : "Text mode"}
          <select
            value={tolerant ? "tolerant" : "literal"}
            onChange={(e) => {
              clear();
              setTolerant(e.target.value === "tolerant");
            }}
          >
            <option value="literal">{es ? "Literal" : "Literal"}</option>
            <option value="tolerant">{es ? "Tolerante" : "Tolerant"}</option>
          </select>
        </label>
        {tolerant && (
          <label>
            {es ? "Errores por palabra" : "Edits per word"}
            <select
              value={maxEdits}
              onChange={(e) => {
                clear();
                setMaxEdits(Number(e.target.value) as 0 | 1 | 2);
              }}
            >
              <option value={0}>0</option>
              <option value={1}>1</option>
              <option value={2}>2</option>
            </select>
          </label>
        )}
        <label>
          {es
            ? "Texto (requerido si es tolerante)"
            : "Text (required for tolerant search)"}
          <input
            maxLength={256}
            value={text}
            onChange={(e) => {
              clear();
              setText(e.target.value);
            }}
          />
        </label>
        <details className="av-search-more">
          <summary>
            {es ? "Más filtros" : "More filters"} ·{" "}
            {es
              ? "Categoría, responsable y prioridad"
              : "Category, assignee and priority"}
            {(categoryId || (kind === "TIMED" && assigneeId) || priority) && (
              <strong>{es ? " · Activos" : " · Active"}</strong>
            )}
          </summary>
          <div>
            {" "}
            <CategoryFilter
              locale={locale}
              selected={categoryId}
              onChange={(value) => {
                setCategoryId(value);
                clear();
              }}
              disabled={busy || civilPending}
              onUnauthorized={onUnauthorized}
            />
            <label>
              {es
                ? "Identificador de categoría (opcional)"
                : "Category identifier (optional)"}
              <input
                value={categoryId}
                onChange={(e) => {
                  clear();
                  setCategoryId(e.target.value);
                }}
              />
            </label>
            {kind === "TIMED" && (
              <AssigneeFilter
                locale={locale}
                selected={assigneeId}
                onChange={(value) => {
                  setAssigneeId(value);
                  clear();
                }}
                disabled={busy || civilPending}
                onUnauthorized={onUnauthorized}
              />
            )}
            {kind === "TIMED" && (
              <label>
                {es
                  ? "Identificador de responsable (opcional)"
                  : "Assignee identifier (optional)"}
                <input
                  value={assigneeId}
                  onChange={(e) => {
                    clear();
                    setAssigneeId(e.target.value);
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
                  clear();
                }}
              >
                <option value="">{es ? "Todas" : "All"}</option>
                <option value="LOW">{es ? "Baja" : "Low"}</option>
                <option value="NORMAL">Normal</option>
                <option value="HIGH">{es ? "Alta" : "High"}</option>
                <option value="URGENT">{es ? "Urgente" : "Urgent"}</option>
              </select>
            </label>{" "}
          </div>
        </details>
        <button type="button" className="primary" onClick={submit}>
          {es ? "Buscar" : "Search"}
        </button>
      </fieldset>
      {busy && <LoadingSkeleton shape="list" locale={locale} />}
      {message && <p role="status">{message}</p>}
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              disabled={openDisabled || civilPending}
              onClick={() => {
                if (query?.type === "TIMED") onOpenTimed(item.id);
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
            {item.startsAt
              ? new Intl.DateTimeFormat(locale, {
                  dateStyle: "medium",
                  timeStyle: "short",
                  hour12: true,
                }).format(new Date(item.startsAt))
              : item.startDate}
            {item.endsAt
              ? ` – ${new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", hour12: true }).format(new Date(item.endsAt))}`
              : item.endDate
                ? ` – ${item.endDate} (${es ? "fin exclusivo" : "exclusive end"})`
                : ""}
          </li>
        ))}
      </ul>
      {query && cursor && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void load(query, cursor)}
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
            clear();
          }}
        />
      )}
    </section>
  );
}
