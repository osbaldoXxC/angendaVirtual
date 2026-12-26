import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";

type Item = { id: string; name: string; color: string; version: number };
type Request = {
  requestKey: string;
  baseVersion: number;
  confirmed: true;
  name?: string;
  color?: string;
};
export function CategoryManagement({
  locale,
  session,
  item,
  mode,
  onUnauthorized,
  onClose,
  onChanged,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  item: Item;
  mode: "edit" | "retire";
  onUnauthorized(): void;
  onClose(): void;
  onChanged(): void;
}) {
  const { themed, palette } = useNativeTheme();
  const es = locale === "es-MX";
  const [name, setName] = useState(item.name);
  const [color, setColor] = useState(item.color);
  const [review, setReview] = useState(false);
  const [pending, setPending] = useState<Request | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function send(body: Request) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await session.write(
        `/api/v1/categories/${item.id}/${mode}`,
        body,
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 200) {
        const data = await response.json();
        if (turn !== generation.current) return;
        if (
          !Number.isInteger(data.version) ||
          data.version !== body.baseVersion + 1
        )
          throw Error();
        setPending(null);
        setDone(true);
        setMessage(
          es
            ? "Cambio confirmado. El historial se conserva."
            : "Change confirmed. History is preserved.",
        );
        onChanged();
        return;
      }
      if (
        response.status === 409 ||
        response.status === 412 ||
        response.status === 400 ||
        response.status === 404
      ) {
        setPending(null);
        setReview(false);
        setDone(true);
        setMessage(
          es
            ? "No se aplicó el cambio. La categoría pudo cambiar o el nombre estar en uso; vuelve a cargar el catálogo."
            : "The change was not applied. The category may have changed or the name may be in use; reload the catalog.",
        );
        return;
      }
      setMessage(
        es
          ? "No se pudo confirmar el cambio. Puede haber asociaciones actuales o históricas, o el servicio estar protegido o no disponible. Reintenta la misma solicitud."
          : "The change could not be confirmed. Current or historical associations, service protection, or unavailability may prevent it. Retry the same request.",
      );
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "Resultado incierto. Reintenta la misma solicitud."
            : "Result uncertain. Retry the same request.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  function confirm() {
    if (flight.current || pending || done) return;
    if (!globalThis.crypto?.randomUUID) {
      setMessage(
        es
          ? "No se puede generar una clave segura."
          : "A secure request key cannot be generated.",
      );
      return;
    }
    if (mode === "edit" && (!name.trim() || !color.trim())) {
      setMessage(es ? "Indica nombre y color." : "Enter a name and color.");
      return;
    }
    const request: Request = {
      requestKey: globalThis.crypto.randomUUID(),
      baseVersion: item.version,
      confirmed: true,
      ...(mode === "edit" ? { name, color } : {}),
    };
    setPending(request);
    void send(request);
  }
  const button = (label: string, action: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy || disabled }}
      disabled={busy || disabled}
      onPress={action}
      style={[
        themed.outline,
        {
          padding: 10,
          borderWidth: 1,
          opacity: busy || disabled ? 0.6 : 1,
        },
      ]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 10 }}>
      <Text style={themed.text} accessibilityRole="header">
        {mode === "edit"
          ? es
            ? "Editar categoría"
            : "Edit category"
          : es
            ? "Retirar categoría"
            : "Retire category"}
      </Text>
      <Text style={themed.text}>
        {item.name} · {es ? "Revisión" : "Revision"} {item.version}
      </Text>
      <Text style={themed.text}>
        {es
          ? "El historial se conserva. Las citas activas pueden impedir el retiro; la edición puede estar limitada por asociaciones históricas."
          : "History is preserved. Active appointments may prevent retirement; historical associations may restrict editing."}
      </Text>
      {message ? (
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
      {mode === "edit" && !review && !pending && !done && (
        <>
          <Text style={themed.text}>{es ? "Nombre" : "Name"}</Text>
          <TextInput
            placeholderTextColor={palette.muted}
            accessibilityLabel={es ? "Nombre" : "Name"}
            editable={!busy}
            value={name}
            onChangeText={setName}
            style={[themed.input, { borderWidth: 1, padding: 8 }]}
          />
          <Text style={themed.text}>{es ? "Color" : "Color"}</Text>
          <TextInput
            placeholderTextColor={palette.muted}
            accessibilityLabel={es ? "Color" : "Color"}
            editable={!busy}
            value={color}
            onChangeText={setColor}
            style={[themed.input, { borderWidth: 1, padding: 8 }]}
          />
        </>
      )}
      {!review &&
        !pending &&
        !done &&
        button(es ? "Revisar cambio" : "Review change", () => setReview(true))}
      {review && !pending && !done && (
        <>
          <Text style={themed.text}>
            {mode === "edit"
              ? name + " · " + color
              : es
                ? "La categoría dejará de aparecer en el catálogo activo."
                : "The category will no longer appear in the active catalog."}
          </Text>
          {button(es ? "Confirmar" : "Confirm", confirm)}
          {button(es ? "Volver" : "Back", () => setReview(false))}
        </>
      )}
      {pending &&
        button(
          es ? "Reintentar la misma solicitud" : "Retry the same request",
          () => void send(pending),
        )}
      {button(es ? "Cerrar" : "Close", onClose, !!pending)}
    </View>
  );
}
