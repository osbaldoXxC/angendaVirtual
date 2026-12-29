import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { CustomModalityHistory } from "./CustomModalityHistory";
import { getWithSession, post } from "./http";
import type { Locale } from "./messages";
type Item = { id: string; name: string; version: number };
type Pending = { path: string; body: Record<string, unknown> };
export function CustomModalities({
  locale,
  onUnauthorized,
}: {
  locale: Locale;
  onUnauthorized(): void;
}) {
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
      const response = await getWithSession(
        `/api/v1/custom-modalities/${encodeURIComponent(scope)}${next ? `/page/${encodeURIComponent(next)}` : ""}`,
      );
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
      const response = await post(request.path, request.body);
      if (turn !== generation.current) return;
      if (response.status === 401) {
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
  return (
    <section>
      <h2>{es ? "Modalidades personalizadas" : "Custom modalities"}</h2>
      {busy && !pending && <LoadingSkeleton shape="list" locale={locale} />}
      <p>
        {es
          ? "Las modalidades personalizadas pueden usarse en citas civiles y con hora."
          : "Custom modalities can be used for civil and timed appointments."}
      </p>
      {message && <p role="status">{message}</p>}
      <fieldset disabled={busy || !!pending}>
        <label>
          {es
            ? "Propietario (vacío para mi agenda)"
            : "Owner (empty for my calendar)"}
          <input
            value={owner}
            onChange={(e) => {
              clear();
              setOwner(e.target.value);
            }}
          />
        </label>
        <button type="button" onClick={() => void load()}>
          {es ? "Cargar catálogo" : "Load catalog"}
        </button>
        {cursor && (
          <button type="button" onClick={() => void load(cursor)}>
            {es ? "Cargar más" : "Load more"}
          </button>
        )}
        <label>
          {es ? "Nombre" : "Name"}
          <input
            maxLength={256}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <button
          type="button"
          onClick={() => submit(editing ? "edit" : "create")}
        >
          {editing
            ? es
              ? "Confirmar edición"
              : "Confirm edit"
            : es
              ? "Crear"
              : "Create"}
        </button>
        {editing && (
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setName("");
            }}
          >
            {es ? "Cancelar edición" : "Cancel edit"}
          </button>
        )}
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              {item.name} · {item.id} · {es ? "Revisión" : "Revision"}{" "}
              {item.version}
              <button
                type="button"
                onClick={() => {
                  setEditing(item);
                  setName(item.name);
                  setRetiring(null);
                }}
              >
                {es ? "Editar" : "Edit"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setRetiring(item);
                  setEditing(null);
                }}
              >
                {es ? "Retirar" : "Retire"}
              </button>
            </li>
          ))}
        </ul>
        {retiring && (
          <>
            <p>
              {es ? "Confirmar retiro de" : "Confirm retirement of"}:{" "}
              {retiring.name}
            </p>
            <button type="button" onClick={() => submit("retire")}>
              {es ? "Confirmar retiro" : "Confirm retirement"}
            </button>
            <button type="button" onClick={() => setRetiring(null)}>
              {es ? "Volver" : "Back"}
            </button>
          </>
        )}
      </fieldset>
      {pending && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void send(pending)}
        >
          {es ? "Reintentar la misma solicitud" : "Retry the same request"}
        </button>
      )}
      {!owner.trim() && (
        <CustomModalityHistory
          locale={locale}
          onUnauthorized={onUnauthorized}
        />
      )}
    </section>
  );
}
