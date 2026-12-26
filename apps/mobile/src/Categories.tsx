import { useNativeTheme } from "./native-theme";
import { CategoryManagement } from "./CategoryManagement";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";

type Category = {
  id: string;
  name: string;
  color: string;
  retired?: boolean;
  version?: number;
};
type Pending = {
  path: string;
  body: Record<string, unknown>;
  kind: "create" | "assign";
};
export function Categories({
  locale,
  session,
  onUnauthorized,
  onChanged,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
  onChanged(): void;
}) {
  const { themed, palette } = useNativeTheme();
  const es = locale === "es-MX";
  const [managing, setManaging] = useState<{
    item: Category & { version: number };
    mode: "edit" | "retire";
  } | null>(null);
  const [items, setItems] = useState<Category[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState("");
  const [appointmentId, setAppointmentId] = useState("");
  const [target, setTarget] = useState("");
  const [version, setVersion] = useState<number | null>(null);
  const [selected, setSelected] = useState<Category[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [review, setReview] = useState(false);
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
  async function load(kind: "catalog" | "appointment", next?: string) {
    if (flight.current || pending) return;
    if (kind === "appointment" && !/^[0-9a-f-]{36}$/i.test(appointmentId)) {
      setMessage(
        es
          ? "Revisa el identificador de la cita."
          : "Check the appointment identifier.",
      );
      return;
    }
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const path =
        kind === "catalog"
          ? next
            ? `/api/v1/categories/page/${encodeURIComponent(next)}`
            : "/api/v1/categories/"
          : `/api/v1/categories/appointments/${encodeURIComponent(appointmentId)}`;
      const response = await session.read(path);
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
        !data.items.every(
          (x: Category) =>
            typeof x.id === "string" &&
            typeof x.name === "string" &&
            typeof x.color === "string",
        )
      )
        throw Error();
      if (kind === "catalog") {
        if (
          !(data.nextCursor === null || typeof data.nextCursor === "string") ||
          !data.items.every(
            (x: Category) =>
              Number.isInteger(x.version) && Number(x.version) > 0,
          )
        )
          throw Error();
        setItems((old) => (next ? [...old, ...data.items] : data.items));
        setCursor(data.nextCursor);
      } else {
        if (
          !Number.isInteger(data.version) ||
          data.version < 1 ||
          data.items.length > 10
        )
          throw Error();
        setTarget(appointmentId);
        setVersion(data.version);
        setSelected(data.items);
        setReview(false);
      }
    } catch {
      if (turn === generation.current)
        setMessage(
          es ? "No se pudieron cargar los datos." : "Could not load the data.",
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
      if (response.status === 200 || response.status === 201) {
        const data = await response.json();
        if (turn !== generation.current) return;
        if (
          !Number.isInteger(data.version) ||
          (request.kind === "assign" &&
            data.version !== Number(request.body.baseVersion) + 1) ||
          (request.kind === "create" &&
            (data.version !== 1 || typeof data.id !== "string"))
        )
          throw Error();
        setPending(null);
        setReview(false);
        if (request.kind === "assign") {
          setVersion(null);
          setTarget("");
          setSelected([]);
          onChanged();
        } else {
          setName("");
          setColor("");
          setItems([]);
          setCursor(null);
        }
        setMessage(es ? "Cambio confirmado." : "Change confirmed.");
        return;
      }
      if ([400, 404, 409, 412].includes(response.status)) {
        setPending(null);
        setReview(false);
        if (request.kind === "assign") setVersion(null);
        setMessage(
          es
            ? "La solicitud no se aplicó. Revisa los datos y vuelve a consultar."
            : "The request was not applied. Check the details and reload.",
        );
        return;
      }
      setMessage(
        es
          ? "Servicio no disponible o resultado incierto. Reintenta la misma solicitud."
          : "Service unavailable or result uncertain. Retry the same request.",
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
  function prepare(kind: "create" | "assign") {
    if (pending || flight.current || !globalThis.crypto?.randomUUID) {
      if (!globalThis.crypto?.randomUUID)
        setMessage(
          es
            ? "No se puede generar una clave segura."
            : "A secure request key cannot be generated.",
        );
      return;
    }
    if (kind === "create") {
      if (!name.trim() || !color.trim()) {
        setMessage(es ? "Indica nombre y color." : "Enter a name and color.");
        return;
      }
      const request: Pending = {
        kind,
        path: "/api/v1/categories/",
        body: { requestKey: globalThis.crypto.randomUUID(), name, color },
      };
      setPending(request);
      void send(request);
      return;
    }
    if (
      version === null ||
      selected.length > 10 ||
      selected.some((x) => x.retired)
    ) {
      setMessage(
        es
          ? "Selecciona hasta 10 categorías activas."
          : "Select up to 10 active categories.",
      );
      return;
    }
    const request: Pending = {
      kind,
      path: `/api/v1/categories/appointments/${encodeURIComponent(target)}`,
      body: {
        requestKey: globalThis.crypto.randomUUID(),
        baseVersion: version,
        categoryIds: selected.map((x) => x.id),
      },
    };
    setPending(request);
    void send(request);
  }
  function toggle(item: Category) {
    setSelected((old) =>
      old.some((x) => x.id === item.id)
        ? old.filter((x) => x.id !== item.id)
        : old.length < 10
          ? [...old, item]
          : old,
    );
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
        editable={!busy && !pending && !review && !managing}
        value={value}
        onChangeText={change}
        style={[themed.input, { borderWidth: 1, padding: 8 }]}
      />
    </View>
  );
  return (
    <View style={{ padding: 12, gap: 10 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Categorías" : "Categories"}
      </Text>
      {message ? (
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
      {input(es ? "Nombre" : "Name", name, setName)}
      {input(es ? "Color" : "Color", color, setColor)}
      {button(
        es ? "Crear categoría" : "Create category",
        () => prepare("create"),
        !!pending || review || !!managing,
      )}
      {button(
        es ? "Cargar categorías" : "Load categories",
        () => void load("catalog"),
        !!pending || review,
      )}
      {cursor &&
        button(
          es ? "Cargar más" : "Load more",
          () => void load("catalog", cursor),
          !!pending || review,
        )}
      {items.map((item) => (
        <View key={item.id}>
          <Text style={themed.text}>
            {item.name} · {item.color} · {item.id} ·{" "}
            {es ? "Revisión" : "Revision"} {item.version}
          </Text>
          {typeof item.version === "number" && (
            <>
              {button(
                es ? "Editar" : "Edit",
                () =>
                  setManaging({
                    item: item as Category & { version: number },
                    mode: "edit",
                  }),
                !!pending || review || !!managing,
              )}
              {button(
                es ? "Retirar" : "Retire",
                () =>
                  setManaging({
                    item: item as Category & { version: number },
                    mode: "retire",
                  }),
                !!pending || review || !!managing,
              )}
            </>
          )}
        </View>
      ))}
      {managing && (
        <CategoryManagement
          locale={locale}
          session={session}
          item={managing.item}
          mode={managing.mode}
          onUnauthorized={onUnauthorized}
          onClose={() => setManaging(null)}
          onChanged={() => {
            setItems([]);
            setCursor(null);
            setVersion(null);
            setSelected([]);
          }}
        />
      )}
      {input(
        es ? "Identificador de cita" : "Appointment identifier",
        appointmentId,
        (value) => {
          setAppointmentId(value);
          setVersion(null);
        },
      )}
      {button(
        es ? "Consultar categorías de la cita" : "Load appointment categories",
        () => void load("appointment"),
        !!pending || review,
      )}
      {version !== null && (
        <>
          <Text style={themed.text}>
            {es ? "Revisión" : "Revision"}: {version}.{" "}
            {es
              ? "Selecciona de 0 a 10 categorías. Si hay una referencia retirada, se conserva y la edición de categorías está temporalmente bloqueada."
              : "Select 0 to 10 categories. Retired references are preserved and temporarily prevent category changes."}
          </Text>
          {selected.map((item) => (
            <View key={item.id}>
              {button(
                "✓ " +
                  item.name +
                  (item.retired
                    ? es
                      ? " (retirada; referencia histórica)"
                      : " (retired; historical reference)"
                    : ""),
                () => toggle(item),
                !!pending || review || selected.some((x) => x.retired),
              )}
            </View>
          ))}
          {items
            .filter((item) => !selected.some((x) => x.id === item.id))
            .map((item) => (
              <View key={item.id}>
                {button(
                  item.name + " · " + item.color,
                  () => toggle(item),
                  !!pending || review || selected.some((x) => x.retired),
                )}
              </View>
            ))}
          {button(
            es ? "Revisar asignación" : "Review assignment",
            () => setReview(true),
            !!pending || review || selected.some((x) => x.retired),
          )}
        </>
      )}
      {review && !pending && (
        <>
          <Text style={themed.text}>
            {es
              ? "Confirma el reemplazo de las categorías de esta cita:"
              : "Confirm replacement of this appointment's categories:"}{" "}
            {selected.map((x) => x.name).join(", ") ||
              (es ? "ninguna" : "none")}
          </Text>
          {button(es ? "Confirmar" : "Confirm", () => prepare("assign"))}
          {button(es ? "Volver" : "Back", () => setReview(false))}
        </>
      )}
      {pending &&
        button(
          es ? "Reintentar la misma solicitud" : "Retry the same request",
          () => void send(pending),
        )}
    </View>
  );
}
