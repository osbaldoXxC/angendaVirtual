import { useNativeTheme } from "./native-theme";
import {
  validRecurrenceReference,
  type RecurrenceReference,
} from "./recurrence-reference";
import { AssigneeFilter } from "./AssigneeFilter";
import { CategoryFilter } from "./CategoryFilter";
import { CivilCalendarDetail } from "./CivilCalendarDetail";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";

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

export function DateRangeSearch({
  locale,
  session,
  onUnauthorized,
  onOpenTimed,
  openDisabled,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
  onOpenTimed(id: string): void;
  openDisabled: boolean;
}) {
  const { themed, palette } = useNativeTheme();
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
      const response = await session.read(
        value.maxEdits === undefined
          ? "/api/v1/appointment-search/"
          : "/api/v1/appointment-search/tolerant/",
        { ...value, ...(next ? { cursor: next } : {}) },
      );
      if (turn.current !== generation) return;
      if (!response || response.status === 401) {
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
      if (!resultItems.length && !next)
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
  const button = (label: string, action: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy || civilPending }}
      disabled={busy || civilPending}
      onPress={action}
      style={[themed.outline, { padding: 10, borderWidth: 1 }]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ padding: 12, gap: 8 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Buscar por rango" : "Search by range"}
      </Text>
      <Text style={themed.text}>
        {es
          ? "Inicio incluido y final excluido; las fechas civiles no tienen hora."
          : "Start is inclusive and end is exclusive; civil dates have no time."}
      </Text>
      {(["TIMED", "DATE_ONLY", "ALL_DAY"] as Kind[]).map((value) => (
        <View key={value}>
          {button(
            `${kind === value ? "✓ " : ""}${value === "TIMED" ? (es ? "Con hora" : "Timed") : value === "DATE_ONLY" ? (es ? "Solo fecha" : "Date only") : es ? "Todo el día" : "All day"}`,
            () => {
              clear();
              setKind(value);
              setStart("");
              setEnd("");
            },
          )}
        </View>
      ))}
      <Text style={themed.text}>{es ? "Inicio" : "Start"}</Text>
      <TextInput
        placeholderTextColor={palette.muted}
        accessibilityLabel={es ? "Inicio del rango" : "Range start"}
        editable={!busy && !civilPending}
        value={start}
        placeholder={
          kind === "TIMED" ? "2026-01-01T10:00:00-06:00" : "YYYY-MM-DD"
        }
        onChangeText={(value) => {
          clear();
          setStart(value);
        }}
        style={[themed.input, { borderWidth: 1, padding: 8 }]}
      />
      <Text style={themed.text}>
        {es ? "Final exclusivo" : "Exclusive end"}
      </Text>
      <TextInput
        placeholderTextColor={palette.muted}
        accessibilityLabel={es ? "Final exclusivo" : "Exclusive end"}
        editable={!busy && !civilPending}
        value={end}
        placeholder={
          kind === "TIMED" ? "2026-01-02T10:00:00-06:00" : "YYYY-MM-DD"
        }
        onChangeText={(value) => {
          clear();
          setEnd(value);
        }}
        style={[themed.input, { borderWidth: 1, padding: 8 }]}
      />
      {button(
        (!tolerant ? "✓ " : "") + (es ? "Texto literal" : "Literal text"),
        () => {
          clear();
          setTolerant(false);
        },
      )}
      {button(
        (tolerant ? "✓ " : "") + (es ? "Texto tolerante" : "Tolerant text"),
        () => {
          clear();
          setTolerant(true);
        },
      )}
      {tolerant && (
        <>
          <Text style={themed.text}>
            {es ? "Errores por palabra" : "Edits per word"}
          </Text>
          {([0, 1, 2] as const).map((value) => (
            <View key={value}>
              {button((maxEdits === value ? "✓ " : "") + value, () => {
                clear();
                setMaxEdits(value);
              })}
            </View>
          ))}
        </>
      )}
      <Text style={themed.text}>
        {es
          ? "Texto (requerido si es tolerante)"
          : "Text (required for tolerant search)"}
      </Text>
      <TextInput
        placeholderTextColor={palette.muted}
        accessibilityLabel={es ? "Texto literal" : "Literal text"}
        editable={!busy && !civilPending}
        maxLength={256}
        value={text}
        onChangeText={(value) => {
          clear();
          setText(value);
        }}
        style={[themed.input, { borderWidth: 1, padding: 8 }]}
      />
      <CategoryFilter
        locale={locale}
        session={session}
        selected={categoryId}
        onChange={(value) => {
          setCategoryId(value);
          clear();
        }}
        disabled={busy || civilPending}
        onUnauthorized={onUnauthorized}
      />
      <Text style={themed.text}>
        {es
          ? "Identificador de categoría (opcional)"
          : "Category identifier (optional)"}
      </Text>
      <TextInput
        placeholderTextColor={palette.muted}
        accessibilityLabel={
          es ? "Identificador de categoría" : "Category identifier"
        }
        editable={!busy && !civilPending}
        value={categoryId}
        onChangeText={(value) => {
          clear();
          setCategoryId(value);
        }}
        style={[themed.input, { borderWidth: 1, padding: 8 }]}
      />
      {kind === "TIMED" && (
        <AssigneeFilter
          locale={locale}
          session={session}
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
        <>
          <Text style={themed.text}>
            {es
              ? "Identificador de responsable (opcional)"
              : "Assignee identifier (optional)"}
          </Text>
          <TextInput
            placeholderTextColor={palette.muted}
            accessibilityLabel={
              es ? "Identificador de responsable" : "Assignee identifier"
            }
            editable={!busy && !civilPending}
            value={assigneeId}
            onChangeText={(value) => {
              clear();
              setAssigneeId(value);
            }}
            style={[themed.input, { borderWidth: 1, padding: 8 }]}
          />
        </>
      )}
      <Text style={themed.text}>{es ? "Prioridad" : "Priority"}</Text>
      {(
        [
          ["", es ? "Todas" : "All"],
          ["LOW", es ? "Baja" : "Low"],
          ["NORMAL", "Normal"],
          ["HIGH", es ? "Alta" : "High"],
          ["URGENT", es ? "Urgente" : "Urgent"],
        ] as [typeof priority, string][]
      ).map(([value, label]) => (
        <View key={value}>
          {button((priority === value ? "✓ " : "") + label, () => {
            setPriority(value);
            clear();
          })}
        </View>
      ))}{" "}
      {button(es ? "Buscar" : "Search", submit)}
      {message ? (
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
      {items.map((item) => (
        <Text style={themed.text} key={item.id}>
          <Text
            accessibilityRole="button"
            accessibilityState={{ disabled: openDisabled || civilPending }}
            onPress={
              openDisabled || civilPending
                ? undefined
                : () => {
                    if (query?.type === "TIMED") onOpenTimed(item.id);
                    else setCivilId(item.id);
                  }
            }
          >
            {item.title}
          </Text>
          {item.priority === "URGENT" ? (es ? " · Urgente" : " · Urgent") : ""}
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
        </Text>
      ))}
      {query && cursor
        ? button(
            es ? "Cargar más" : "Load more",
            () => void load(query, cursor),
          )
        : null}
      {civilId && (
        <CivilCalendarDetail
          key={civilId}
          locale={locale}
          appointmentId={civilId}
          session={session}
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
    </View>
  );
}
