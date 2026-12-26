import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { CustomModalityHistory } from "./CustomModalityHistory";
import { Pressable, Text, TextInput, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
type Item = { id: string; name: string; version: number };
type Pending = { path: string; body: Record<string, unknown> };
export function CustomModalities({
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
  const [name, setName] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [editing, setEditing] = useState<Item | null>(null);
  const [retiring, setRetiring] = useState<Item | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const flight = useRef(false),
    generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  const scope = owner.trim() || "me";
  function clear() {
    generation.current++;
    setItems([]);
    setCursor(null);
    setEditing(null);
    setRetiring(null);
    setMessage("");
  }
  async function load(next?: string) {
    if (flight.current || pending) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await session.read(
        `/api/v1/custom-modalities/${encodeURIComponent(scope)}${next ? `/page/${encodeURIComponent(next)}` : ""}`,
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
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
          (x: Item) =>
            typeof x.id === "string" &&
            typeof x.name === "string" &&
            Number.isInteger(x.version),
        )
      )
        throw Error();
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
    } catch {
      if (turn === generation.current)
        setMessage(
          es ? "No se pudo cargar el catálogo." : "Could not load the catalog.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function send(request: Pending) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await session.write(request.path, request.body);
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.ok) {
        const data = await response.json();
        if (turn !== generation.current) return;
        if (typeof data.id !== "string" || !Number.isInteger(data.version))
          throw Error();
        setPending(null);
        setEditing(null);
        setRetiring(null);
        setName("");
        setItems([]);
        setCursor(null);
        setMessage(
          es
            ? "Cambio confirmado; vuelve a cargar el catálogo."
            : "Change confirmed; reload the catalog.",
        );
        return;
      }
      if ([400, 404, 409, 412].includes(response.status)) {
        setPending(null);
        setMessage(
          es
            ? "No se aplicó; revisa el vínculo, nombre o versión y vuelve a cargar."
            : "Not applied; check the link, name or version and reload.",
        );
        return;
      }
      setMessage(
        es
          ? "Resultado no confirmado. Reintenta la misma solicitud."
          : "Result unconfirmed. Retry the same request.",
      );
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "Resultado no confirmado. Reintenta la misma solicitud."
            : "Result unconfirmed. Retry the same request.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  function submit(operation: "create" | "edit" | "retire") {
    if (flight.current || pending || !globalThis.crypto?.randomUUID) return;
    const target =
      operation === "edit" ? editing : operation === "retire" ? retiring : null;
    if (
      (operation !== "retire" && !name.trim()) ||
      (operation !== "create" && !target)
    )
      return;
    const body = {
      requestKey: globalThis.crypto.randomUUID(),
      ...(operation !== "create"
        ? { baseVersion: target!.version, confirmed: true }
        : {}),
      ...(operation !== "retire" ? { name } : {}),
    };
    const request = {
      path: `/api/v1/custom-modalities/${encodeURIComponent(scope)}/${operation === "create" ? "create" : `${encodeURIComponent(target!.id)}/${operation}`}`,
      body,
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
      style={[themed.outline, { padding: 10, borderWidth: 1 }]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 8 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Modalidades personalizadas" : "Custom modalities"}
      </Text>
      <Text style={themed.text}>
        {es
          ? "Las modalidades personalizadas pueden usarse en citas civiles y con hora."
          : "Custom modalities can be used for civil and timed appointments."}
      </Text>
      {message ? (
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
      <Text style={themed.text}>
        {es
          ? "Propietario (vacío para mi agenda)"
          : "Owner (empty for my calendar)"}
      </Text>
      <TextInput
        placeholderTextColor={palette.muted}
        accessibilityLabel={es ? "Propietario" : "Owner"}
        editable={!busy && !pending}
        value={owner}
        onChangeText={(value) => {
          clear();
          setOwner(value);
        }}
        style={[themed.input, { borderWidth: 1, padding: 8 }]}
      />
      {button(
        es ? "Cargar catálogo" : "Load catalog",
        () => void load(),
        !!pending,
      )}
      {cursor &&
        button(
          es ? "Cargar más" : "Load more",
          () => void load(cursor),
          !!pending,
        )}
      <Text style={themed.text}>{es ? "Nombre" : "Name"}</Text>
      <TextInput
        placeholderTextColor={palette.muted}
        accessibilityLabel={es ? "Nombre" : "Name"}
        editable={!busy && !pending}
        maxLength={256}
        value={name}
        onChangeText={setName}
        style={[themed.input, { borderWidth: 1, padding: 8 }]}
      />
      {button(
        editing
          ? es
            ? "Confirmar edición"
            : "Confirm edit"
          : es
            ? "Crear"
            : "Create",
        () => submit(editing ? "edit" : "create"),
        !!pending,
      )}
      {editing &&
        button(
          es ? "Cancelar edición" : "Cancel edit",
          () => {
            setEditing(null);
            setName("");
          },
          !!pending,
        )}
      {items.map((item) => (
        <View key={item.id}>
          <Text style={themed.text}>
            {item.name} · {item.id} · {es ? "Revisión" : "Revision"}{" "}
            {item.version}
          </Text>
          {button(
            es ? "Editar" : "Edit",
            () => {
              setEditing(item);
              setName(item.name);
              setRetiring(null);
            },
            !!pending,
          )}
          {button(
            es ? "Retirar" : "Retire",
            () => {
              setRetiring(item);
              setEditing(null);
            },
            !!pending,
          )}
        </View>
      ))}
      {retiring && (
        <>
          <Text style={themed.text}>
            {es ? "Confirmar retiro de" : "Confirm retirement of"}:{" "}
            {retiring.name}
          </Text>
          {button(
            es ? "Confirmar retiro" : "Confirm retirement",
            () => submit("retire"),
            !!pending,
          )}
          {button(es ? "Volver" : "Back", () => setRetiring(null), !!pending)}
        </>
      )}
      {pending &&
        button(
          es ? "Reintentar la misma solicitud" : "Retry the same request",
          () => void send(pending),
        )}
      {!owner.trim() && (
        <CustomModalityHistory
          locale={locale}
          session={session}
          onUnauthorized={onUnauthorized}
        />
      )}
    </View>
  );
}
