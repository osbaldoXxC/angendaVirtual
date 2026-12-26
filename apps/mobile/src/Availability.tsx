import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
import { CivilAvailability } from "./CivilAvailability";

type Interval = { startsAt: string; endsAt: string };
const instant =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function Availability({
  locale,
  session,
  onUnauthorized,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
}) {
  const { themed, palette } = useNativeTheme();
  const es = locale === "es-MX";
  const [owner, setOwner] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [intervals, setIntervals] = useState<Interval[]>([]);
  const [coverage, setCoverage] = useState<"complete" | "incomplete" | null>(
    null,
  );
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function consult() {
    if (flight.current) return;
    setIntervals([]);
    setCoverage(null);
    setMessage("");
    if (
      !uuid.test(owner) ||
      !instant.test(start) ||
      !instant.test(end) ||
      !Number.isFinite(Date.parse(start)) ||
      !Number.isFinite(Date.parse(end)) ||
      Date.parse(start) >= Date.parse(end)
    ) {
      setMessage(
        es
          ? "Revisa el identificador y el rango con desplazamiento explícito."
          : "Check the identifier and range with an explicit offset.",
      );
      return;
    }
    flight.current = true;
    setBusy(true);
    const turn = generation.current;
    try {
      const response = await session.write(`/api/v1/availability/${owner}`, {
        startsAt: start,
        endsAt: end,
      });
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 404) {
        setMessage(
          es ? "El vínculo no está disponible." : "The link is unavailable.",
        );
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.intervals) ||
        (data.coverage !== "complete" && data.coverage !== "incomplete") ||
        !data.intervals.every(
          (x: Interval) =>
            typeof x.startsAt === "string" &&
            typeof x.endsAt === "string" &&
            instant.test(x.startsAt) &&
            instant.test(x.endsAt) &&
            Number.isFinite(Date.parse(x.startsAt)) &&
            Date.parse(x.startsAt) < Date.parse(x.endsAt),
        )
      )
        throw Error();
      setIntervals(
        data.intervals.map((x: Interval) => ({
          startsAt: x.startsAt,
          endsAt: x.endsAt,
        })),
      );
      setCoverage(data.coverage);
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "No se pudo consultar la disponibilidad."
            : "Could not check availability.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  const input = (
    label: string,
    value: string,
    change: (value: string) => void,
  ) => (
    <View>
      <Text style={themed.text}>{label}</Text>
      <TextInput
        placeholderTextColor={palette.muted}
        accessibilityLabel={label}
        editable={!busy}
        autoCapitalize="none"
        value={value}
        onChangeText={change}
        style={[themed.input, { borderWidth: 1, padding: 8 }]}
      />
    </View>
  );
  return (
    <View style={{ padding: 12, gap: 10 }}>
      {owner && (
        <CivilAvailability
          key={owner}
          locale={locale}
          session={session}
          ownerId={owner}
          onUnauthorized={onUnauthorized}
        />
      )}
      <Text style={themed.text} accessibilityRole="header">
        {es
          ? "Disponibilidad de propietario vinculado"
          : "Linked owner's availability"}
      </Text>
      <Text style={themed.text}>
        {es
          ? "Introduce el identificador y un rango con zona explícita: AAAA-MM-DDTHH:MM:SSZ o con ±HH:MM."
          : "Enter the identifier and a range with an explicit offset: YYYY-MM-DDTHH:MM:SSZ or ±HH:MM."}
      </Text>
      {message ? (
        <Text style={themed.text} accessibilityRole="alert">
          {message}
        </Text>
      ) : null}
      {input(
        es ? "Identificador del propietario" : "Owner identifier",
        owner,
        (value) => {
          setOwner(value);
          setCoverage(null);
          setIntervals([]);
        },
      )}
      {input(es ? "Inicio" : "Start", start, (value) => {
        setStart(value);
        setCoverage(null);
        setIntervals([]);
      })}
      {input(es ? "Fin" : "End", end, (value) => {
        setEnd(value);
        setCoverage(null);
        setIntervals([]);
      })}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: busy }}
        disabled={busy}
        onPress={() => void consult()}
        style={[
          themed.outline,
          { padding: 12, borderWidth: 1, opacity: busy ? 0.6 : 1 },
        ]}
      >
        <Text style={themed.text}>
          {busy
            ? es
              ? "Consultando…"
              : "Checking…"
            : es
              ? "Consultar"
              : "Check"}
        </Text>
      </Pressable>
      {coverage && (
        <>
          <Text style={themed.text} accessibilityLiveRegion="polite">
            {coverage === "incomplete"
              ? es
                ? "Cobertura incompleta: este resultado no garantiza disponibilidad."
                : "Coverage is incomplete: this result does not guarantee availability."
              : es
                ? "Cobertura completa para el rango consultado."
                : "Complete coverage for the requested range."}
          </Text>
          <Text style={themed.text}>
            {es ? "Intervalos ocupados" : "Busy intervals"}
          </Text>
          {!intervals.length && (
            <Text style={themed.text}>
              {es
                ? "No se devolvieron intervalos."
                : "No intervals were returned."}
            </Text>
          )}
          {intervals.map((item, i) => (
            <Text style={themed.text} key={item.startsAt + item.endsAt + i}>
              {item.startsAt} – {item.endsAt}
            </Text>
          ))}
        </>
      )}
    </View>
  );
}
