import { LoadingSkeleton } from "./LoadingSkeleton";
import { CategoryManagement } from "./CategoryManagement";
import { useEffect, useRef, useState } from "react";
import { getWithSession, post } from "./http";
import type { Locale } from "./messages";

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
  onUnauthorized,
  onChanged,
}: {
  locale: Locale;
  onUnauthorized(): void;
  onChanged(): void;
}) {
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
      const response = await getWithSession(path);
      if (turn !== generation.current) return;
      if (response.status === 401) {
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
      const response = await post(request.path, request.body);
      if (turn !== generation.current) return;
      if (response.status === 401) {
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
  return (
    <section>
      <h2>{es ? "Categorías" : "Categories"}</h2>
      {busy && !pending && <LoadingSkeleton shape="list" locale={locale} />}
      {message && <p role="status">{message}</p>}
      <fieldset disabled={busy || !!pending || review || !!managing}>
        <label>
          {es ? "Nombre" : "Name"}
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          {es ? "Color" : "Color"}
          <input value={color} onChange={(e) => setColor(e.target.value)} />
        </label>
        <button type="button" onClick={() => prepare("create")}>
          {es ? "Crear categoría" : "Create category"}
        </button>
        <button type="button" onClick={() => void load("catalog")}>
          {es ? "Cargar categorías" : "Load categories"}
        </button>
        {cursor && (
          <button type="button" onClick={() => void load("catalog", cursor)}>
            {es ? "Cargar más" : "Load more"}
          </button>
        )}
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              {item.name} · {item.color} · {item.id} ·{" "}
              {es ? "Revisión" : "Revision"} {item.version}
              {typeof item.version === "number" && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setManaging({
                        item: item as Category & { version: number },
                        mode: "edit",
                      })
                    }
                  >
                    {es ? "Editar" : "Edit"}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setManaging({
                        item: item as Category & { version: number },
                        mode: "retire",
                      })
                    }
                  >
                    {es ? "Retirar" : "Retire"}
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
        <label>
          {es ? "Identificador de cita" : "Appointment identifier"}
          <input
            value={appointmentId}
            onChange={(e) => {
              setAppointmentId(e.target.value);
              setVersion(null);
            }}
          />
        </label>
        <button type="button" onClick={() => void load("appointment")}>
          {es
            ? "Consultar categorías de la cita"
            : "Load appointment categories"}
        </button>
        {version !== null && (
          <>
            <p>
              {es ? "Revisión" : "Revision"}: {version}.{" "}
              {es
                ? "Selecciona de 0 a 10 categorías. Si hay una referencia retirada, se conserva y la edición de categorías está temporalmente bloqueada."
                : "Select 0 to 10 categories. Retired references are preserved and temporarily prevent category changes."}
            </p>
            {selected.map((item) => (
              <label key={item.id}>
                <input
                  type="checkbox"
                  checked
                  disabled={!!item.retired || selected.some((x) => x.retired)}
                  onChange={() => toggle(item)}
                />
                {item.name}
                {item.retired
                  ? es
                    ? " (retirada; referencia histórica)"
                    : " (retired; historical reference)"
                  : ""}
              </label>
            ))}
            {items
              .filter((item) => !selected.some((x) => x.id === item.id))
              .map((item) => (
                <label key={item.id}>
                  <input
                    type="checkbox"
                    disabled={selected.some((x) => x.retired)}
                    checked={selected.some((x) => x.id === item.id)}
                    onChange={() => toggle(item)}
                  />
                  {item.name} · {item.color}
                </label>
              ))}
            <button
              type="button"
              disabled={selected.some((x) => x.retired)}
              onClick={() => setReview(true)}
            >
              {es ? "Revisar asignación" : "Review assignment"}
            </button>
          </>
        )}
      </fieldset>
      {managing && (
        <CategoryManagement
          locale={locale}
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
      {review && !pending && (
        <div>
          <p>
            {es
              ? "Confirma el reemplazo de las categorías de esta cita:"
              : "Confirm replacement of this appointment's categories:"}{" "}
            {selected.map((x) => x.name).join(", ") ||
              (es ? "ninguna" : "none")}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => prepare("assign")}
          >
            {es ? "Confirmar" : "Confirm"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setReview(false)}
          >
            {es ? "Volver" : "Back"}
          </button>
        </div>
      )}
      {pending && (
        <button disabled={busy} onClick={() => void send(pending)}>
          {es ? "Reintentar la misma solicitud" : "Retry the same request"}
        </button>
      )}
    </section>
  );
}
