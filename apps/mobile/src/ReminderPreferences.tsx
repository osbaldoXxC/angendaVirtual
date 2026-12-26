import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";

export function ReminderPreferences({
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
  const [value, setValue] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  function accept(data: unknown) {
    const offsets = (data as { offsetsMs?: unknown })?.offsetsMs;
    if (
      !Array.isArray(offsets) ||
      offsets.length > 20 ||
      !offsets.every(
        (x) => Number.isSafeInteger(x) && x >= 60000 && x <= 31536000000,
      ) ||
      new Set(offsets).size !== offsets.length
    )
      return false;
    setValue(offsets.join(", "));
    setLoaded(true);
    return true;
  }
  async function load() {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await session.read("/api/v1/reminder-preferences/");
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (!accept(data)) throw Error();
    } catch {
      if (turn === generation.current) {
        setLoaded(false);
        setMessage(
          es
            ? "No se pudieron cargar las preferencias."
            : "Could not load preferences.",
        );
      }
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function save() {
    if (flight.current || !loaded) return;
    const parts = value.trim() ? value.split(",").map((x) => x.trim()) : [];
    if (
      parts.some((x) => !/^\d+$/.test(x)) ||
      parts.some(
        (x) =>
          !Number.isSafeInteger(Number(x)) ||
          Number(x) < 60000 ||
          Number(x) > 31536000000,
      ) ||
      new Set(parts.map(Number)).size !== parts.length ||
      parts.length > 20
    ) {
      setMessage(
        es
          ? "Usa hasta 20 valores distintos entre 60000 y 31536000000 milisegundos."
          : "Use up to 20 distinct values between 60000 and 31536000000 milliseconds.",
      );
      return;
    }
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await session.write(
        "/api/v1/reminder-preferences/update",
        { offsetsMs: parts.map(Number) },
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 409) {
        const data = await response.json().catch(() => null);
        if (turn !== generation.current) return;
        setMessage(
          data?.code === "PENDING_REMINDERS"
            ? es
              ? "Hay recordatorios pendientes; no se pueden cambiar las preferencias ahora."
              : "Pending reminders prevent changing preferences now."
            : es
              ? "Se supera el límite de recordatorios."
              : "The reminder limit was exceeded.",
        );
        return;
      }
      if (response.status === 400) {
        setMessage(es ? "Revisa los valores." : "Check the values.");
        return;
      }
      if (!response.ok) {
        setLoaded(false);
        setMessage(
          es
            ? "Servicio no disponible o resultado incierto. Vuelve a cargar las preferencias."
            : "Service unavailable or result uncertain. Reload the preferences.",
        );
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (!accept(data)) throw Error();
      setMessage(es ? "Preferencias guardadas." : "Preferences saved.");
    } catch {
      if (turn === generation.current) {
        setLoaded(false);
        setMessage(
          es
            ? "Resultado incierto. Vuelve a cargar las preferencias."
            : "Result uncertain. Reload the preferences.",
        );
      }
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  const button = (label: string, action: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy }}
      disabled={busy}
      onPress={action}
      style={[
        themed.outline,
        { padding: 12, borderWidth: 1, opacity: busy ? 0.6 : 1 },
      ]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ padding: 12, gap: 10 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es
          ? "Preferencias generales de recordatorios"
          : "General reminder preferences"}
      </Text>
      <Text style={themed.text}>
        {es
          ? "Se usan al crear recordatorios nuevos; no activan envíos ni modifican avisos existentes."
          : "Used when creating new reminders; they do not enable delivery or change existing reminders."}
      </Text>
      <Text style={themed.text}>
        {es
          ? "Introduce hasta 20 intervalos únicos en milisegundos, separados por comas: de 60000 (1 minuto) a 31536000000 (365 días). Deja vacío para ninguno."
          : "Enter up to 20 unique offsets in milliseconds, separated by commas: from 60000 (1 minute) to 31536000000 (365 days). Leave empty for none."}
      </Text>
      {message ? (
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
      {button(
        es ? "Cargar preferencias" : "Load preferences",
        () => void load(),
      )}
      {loaded && (
        <>
          <Text style={themed.text}>
            {es ? "Intervalos en milisegundos" : "Offsets in milliseconds"}
          </Text>
          <TextInput
            placeholderTextColor={palette.muted}
            accessibilityLabel={
              es ? "Intervalos en milisegundos" : "Offsets in milliseconds"
            }
            editable={!busy}
            value={value}
            onChangeText={setValue}
            style={[themed.input, { borderWidth: 1, padding: 8 }]}
          />
          {button(
            es ? "Guardar preferencias" : "Save preferences",
            () => void save(),
          )}
        </>
      )}
    </View>
  );
}
