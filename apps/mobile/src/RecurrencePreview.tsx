import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";

type Frequency = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
type Ending = "NEVER" | "UNTIL" | "COUNT";
type Occurrence = { ordinal: number; date: string };

export function RecurrencePreview({
  locale,
  session,
  onUnauthorized,
  template,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
  template: Record<string, unknown>;
}) {
  const { themed, palette } = useNativeTheme();
  const es = locale === "es-MX";
  const [start, setStart] = useState("");
  const [windowStart, setWindowStart] = useState("");
  const [end, setEnd] = useState("");
  const [frequency, setFrequency] = useState<Frequency>("MONTHLY");
  const [interval, setInterval] = useState("1");
  const [ending, setEnding] = useState<Ending>("NEVER");
  const [until, setUntil] = useState("");
  const [count, setCount] = useState("1");
  const [items, setItems] = useState<Occurrence[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [active, setActive] = useState<Record<string, unknown> | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [draftRequest, setDraftRequest] = useState<Record<
    string,
    unknown
  > | null>(null);
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  function clear() {
    generation.current++;
    setItems([]);
    setNext(null);
    setActive(null);
    setLoaded(false);
    setMessage("");
  }
  async function preview(rule: Record<string, unknown>, ordinal: number) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await session.read(
        "/api/v1/appointments/civil/recurrence-preview",
        {
          rule,
          window: {
            start: windowStart || start,
            end,
            nextOrdinal: ordinal,
            maxOccurrences: 50,
            maxScanned: 1000,
          },
        },
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.occurrences) ||
        !(data.nextOrdinal === null || Number.isInteger(data.nextOrdinal)) ||
        !data.occurrences.every(
          (item: Occurrence) =>
            typeof item.date === "string" && Number.isInteger(item.ordinal),
        )
      )
        throw new Error();
      setItems((old) =>
        ordinal === 0 ? data.occurrences : [...old, ...data.occurrences],
      );
      setNext(data.nextOrdinal);
      setActive(rule);
      setLoaded(true);
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "No se pudo calcular la vista previa. Revisa los datos."
            : "Could not calculate the preview. Check the details.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function saveDraft(body: Record<string, unknown>) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await session.write(
        "/api/v1/civil-series-drafts/",
        body,
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.ok) {
        const result = await response.json();
        if (turn !== generation.current) return;
        if (typeof result.id !== "string" || result.state !== "DRAFT")
          throw Error();
        setDraftRequest(null);
        setMessage(
          (es
            ? "Borrador guardado, sin activar: "
            : "Draft saved, not active: ") + result.id,
        );
        return;
      }
      if ([400, 404, 409].includes(response.status)) {
        setDraftRequest(null);
        setMessage(
          es
            ? "Revisa los datos de la cita y la regla."
            : "Check the appointment and recurrence details.",
        );
        return;
      }
      setMessage(
        es
          ? "Resultado no confirmado. Reintenta el mismo borrador."
          : "Result unconfirmed. Retry the same draft.",
      );
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "Resultado no confirmado. Reintenta el mismo borrador."
            : "Result unconfirmed. Retry the same draft.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  function prepareDraft() {
    if (draftRequest || !active || !globalThis.crypto?.randomUUID) return;
    const body = {
      template: { ...template, requestKey: globalThis.crypto.randomUUID() },
      rule: active,
    };
    setDraftRequest(body);
    void saveDraft(body);
  }
  function submit() {
    if (flight.current) return;
    const n = Number(interval),
      c = Number(count);
    if (
      !start ||
      !end ||
      (windowStart || start) >= end ||
      !Number.isInteger(n) ||
      n < 1 ||
      n > 10000 ||
      (ending === "UNTIL" && (!until || until < start)) ||
      (ending === "COUNT" && (!Number.isInteger(c) || c < 1 || c > 2147483647))
    ) {
      setMessage(
        es ? "Revisa las fechas y los valores." : "Check the dates and values.",
      );
      return;
    }
    clear();
    void preview(
      {
        startDate: start,
        frequency,
        interval: n,
        end:
          ending === "COUNT"
            ? { type: "COUNT", count: c }
            : ending === "UNTIL"
              ? { type: "UNTIL", date: until }
              : { type: "NEVER" },
      },
      0,
    );
  }
  const input = (
    label: string,
    value: string,
    change: (value: string) => void,
    numeric = false,
  ) => (
    <View>
      <Text style={themed.text}>{label}</Text>
      <TextInput
        placeholderTextColor={palette.muted}
        accessibilityLabel={label}
        editable={!busy}
        value={value}
        keyboardType={numeric ? "number-pad" : "default"}
        onChangeText={(value) => {
          change(value);
          clear();
        }}
        style={[themed.input, { borderWidth: 1, padding: 8 }]}
      />
    </View>
  );
  const button = (label: string, action: () => void, selected = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy, selected }}
      disabled={busy}
      onPress={action}
      style={[
        themed.outline,
        { padding: 10, borderWidth: 1, opacity: busy ? 0.6 : 1 },
      ]}
    >
      <Text style={themed.text}>
        {selected ? "✓ " : ""}
        {label}
      </Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 8, paddingVertical: 12 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Vista previa de recurrencia" : "Recurrence preview"}
      </Text>
      <Text style={themed.text}>
        {es
          ? "Solo calcula fechas; todavía no crea una serie ni citas. Escribe las fechas como AAAA-MM-DD."
          : "Calculates dates only; it does not create a series or appointments. Enter dates as YYYY-MM-DD."}
      </Text>
      {input(es ? "Fecha inicial" : "Start date", start, setStart)}
      {input(
        es ? "Consultar desde (opcional)" : "Preview from (optional)",
        windowStart,
        setWindowStart,
      )}
      {input(
        es ? "Fin exclusivo de la vista" : "Exclusive preview end",
        end,
        setEnd,
      )}
      <Text style={themed.text}>{es ? "Frecuencia" : "Frequency"}</Text>
      {(
        [
          ["DAILY", es ? "Diaria" : "Daily"],
          ["WEEKLY", es ? "Semanal" : "Weekly"],
          ["MONTHLY", es ? "Mensual" : "Monthly"],
          ["YEARLY", es ? "Anual" : "Yearly"],
        ] as [Frequency, string][]
      ).map(([value, label]) => (
        <View key={value}>
          {button(
            label,
            () => {
              setFrequency(value);
              clear();
            },
            frequency === value,
          )}
        </View>
      ))}
      {input(es ? "Intervalo" : "Interval", interval, setInterval, true)}
      <Text style={themed.text}>{es ? "Final de la serie" : "Series end"}</Text>
      {(
        [
          ["NEVER", es ? "Sin fecha final" : "No end date"],
          ["UNTIL", es ? "En una fecha" : "On a date"],
          ["COUNT", es ? "Por número de ocurrencias" : "By occurrence count"],
        ] as [Ending, string][]
      ).map(([value, label]) => (
        <View key={value}>
          {button(
            label,
            () => {
              setEnding(value);
              clear();
            },
            ending === value,
          )}
        </View>
      ))}
      {ending === "UNTIL" &&
        input(
          es ? "Fecha final inclusiva" : "Inclusive end date",
          until,
          setUntil,
        )}
      {ending === "COUNT" &&
        input(
          es ? "Número de ocurrencias" : "Occurrence count",
          count,
          setCount,
          true,
        )}
      {button(es ? "Calcular" : "Calculate", submit)}
      {active &&
        !draftRequest &&
        button(
          es
            ? "Guardar borrador de serie (no activa citas)"
            : "Save series draft (does not schedule appointments)",
          prepareDraft,
        )}
      {draftRequest &&
        button(
          es ? "Reintentar el mismo borrador" : "Retry the same draft",
          () => void saveDraft(draftRequest),
        )}
      {message ? (
        <Text style={themed.text} accessibilityRole="alert">
          {message}
        </Text>
      ) : null}
      {loaded && !items.length && (
        <Text style={themed.text}>
          {next === null
            ? es
              ? "Sin fechas en la vista."
              : "No dates in the preview."
            : es
              ? "Sin fechas todavía; hay más por explorar."
              : "No dates yet; more remain to scan."}
        </Text>
      )}
      {items.map((item) => (
        <Text style={themed.text} key={item.ordinal}>
          {item.date}
        </Text>
      ))}
      {active &&
        next !== null &&
        button(es ? "Ver más" : "Show more", () => void preview(active, next))}
    </View>
  );
}
