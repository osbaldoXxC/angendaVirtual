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
      const response = await session.read(
        query.maxEdits === undefined
          ? "/api/v1/appointment-search/"
          : "/api/v1/appointment-search/tolerant/",
        { ...query, ...(next ? { cursor: next } : {}) },
      );
      if (turn !== generation.current) return;
      if (!response || [401, 403, 404].includes(response.status)) {
        resetResults();
        setCivilId(null);
        setCivilPending(false);
        if (!response || response.status === 401) onUnauthorized();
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
  const button = (label: string, action: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy || civilPending }}
      disabled={busy || civilPending}
      onPress={action}
      style={[
        themed.outline,
        { padding: 10, borderWidth: 1, opacity: busy ? 0.6 : 1 },
      ]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ padding: 12, gap: 10 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Buscar citas propias" : "Search your appointments"}
      </Text>
      <Text style={themed.text}>
        {es
          ? "La búsqueda literal busca texto en título, motivo, lugar o nombres de categorías. La tolerante ignora acentos y mayúsculas y permite la distancia elegida; no interpreta fechas. Una página vacía puede tener continuación."
          : "Literal search matches text in title, reason, place, or category names. Tolerant search ignores accents and case and uses the chosen distance; it does not interpret dates. An empty page can have a continuation."}
      </Text>
      {button((!tolerant ? "✓ " : "") + (es ? "Literal" : "Literal"), () => {
        setTolerant(false);
        resetResults();
      })}
      {button((tolerant ? "✓ " : "") + (es ? "Tolerante" : "Tolerant"), () => {
        setTolerant(true);
        resetResults();
      })}
      {tolerant && (
        <>
          <Text style={themed.text}>
            {es ? "Máximo de errores por palabra" : "Maximum edits per word"}
          </Text>
          {([0, 1, 2] as const).map((value) => (
            <View key={value}>
              {button((maxEdits === value ? "✓ " : "") + value, () => {
                setMaxEdits(value);
                resetResults();
              })}
            </View>
          ))}
        </>
      )}
      {error ? (
        <Text style={themed.text} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      {(
        [
          ["TIMED", es ? "Con hora" : "Timed"],
          ["DATE_ONLY", es ? "Solo fecha" : "Date only"],
          ["ALL_DAY", es ? "Todo el día" : "All day"],
        ] as [Query["type"], string][]
      ).map(([value, label]) => (
        <View key={value}>
          {button((type === value ? "✓ " : "") + label, () => {
            setType(value);
            resetResults();
          })}
        </View>
      ))}
      <Text style={themed.text}>{es ? "Texto" : "Text"}</Text>
      <TextInput
        placeholderTextColor={palette.muted}
        accessibilityLabel={es ? "Texto" : "Text"}
        maxLength={256}
        editable={!busy && !civilPending}
        value={text}
        onChangeText={(value) => {
          setText(value);
          resetResults();
        }}
        style={[themed.input, { borderWidth: 1, padding: 8 }]}
      />
      {
        <>
          <CategoryFilter
            locale={locale}
            session={session}
            selected={category}
            onChange={(value) => {
              setCategory(value);
              resetResults();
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
              es
                ? "Identificador de categoría (opcional)"
                : "Category identifier (optional)"
            }
            editable={!busy && !civilPending}
            value={category}
            onChangeText={(value) => {
              setCategory(value);
              resetResults();
            }}
            style={[themed.input, { borderWidth: 1, padding: 8 }]}
          />
        </>
      }
      {type === "TIMED" && (
        <AssigneeFilter
          locale={locale}
          session={session}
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
        <>
          <Text style={themed.text}>
            {es
              ? "Identificador de responsable vigente (opcional)"
              : "Active assignee identifier (optional)"}
          </Text>
          <TextInput
            placeholderTextColor={palette.muted}
            accessibilityLabel={
              es
                ? "Identificador de responsable vigente"
                : "Active assignee identifier"
            }
            editable={!busy && !civilPending}
            value={assignee}
            onChangeText={(value) => {
              setAssignee(value);
              resetResults();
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
            resetResults();
          })}
        </View>
      ))}
      {button(es ? "Buscar" : "Search", submit)}
      {loaded && !items.length && (
        <Text style={themed.text}>
          {cursor
            ? es
              ? "Sin coincidencias aún; hay más páginas."
              : "No matches yet; more pages remain."
            : es
              ? "Sin resultados."
              : "No results."}
        </Text>
      )}
      {items.map((item) => (
        <Text style={themed.text} key={item.id}>
          <Text
            accessibilityRole="button"
            accessibilityState={{ disabled: openDisabled || civilPending }}
            onPress={
              openDisabled || civilPending
                ? undefined
                : () => {
                    if (item.type === "TIMED") onOpenTimed(item.id);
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
          {item.type === "TIMED"
            ? new Intl.DateTimeFormat(locale, {
                dateStyle: "medium",
                timeStyle: "short",
                hour12: true,
              }).format(new Date(item.startsAt!)) +
              (item.cancelledAt ? (es ? " · Cancelada" : " · Cancelled") : "")
            : (item.type === "ALL_DAY"
                ? es
                  ? "Todo el día"
                  : "All day"
                : es
                  ? "Solo fecha"
                  : "Date only") +
              " · " +
              item.startDate +
              (item.endDate
                ? " – " +
                  item.endDate +
                  (es ? " (fin exclusivo)" : " (exclusive end)")
                : "")}{" "}
          · {item.id} · {es ? "Revisión" : "Revision"} {item.version}
        </Text>
      ))}
      {cursor &&
        active &&
        button(
          es ? "Cargar más" : "Load more",
          () => void search(active, cursor),
        )}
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
            resetResults();
          }}
        />
      )}
    </View>
  );
}
