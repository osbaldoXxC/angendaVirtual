import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { getWithSession, post } from "./http";
import type { Locale } from "./messages";

type Recipient = { id: string; assigneeId: string };
type Batch = {
  requestKey: string;
  appointmentId: string;
  revision: number;
  recipientIds: string[];
  observedRecipientIds: string[];
  customOffsetMs: number[];
  confirmed: true;
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Initial recipient selection only; subsequent changes are governed separately. */
export function InitialReminders({
  locale,
  appointmentId,
  revision,
  onUnauthorized,
  onPendingChange,
  onChanged,
}: {
  locale: Locale;
  appointmentId: string;
  revision: number;
  onUnauthorized(): void;
  onPendingChange(value: boolean): void;
  onChanged(): void;
}) {
  const es = locale === "es-MX",
    flight = useRef(false),
    generation = useRef(0);
  const [owner, setOwner] = useState("");
  const [people, setPeople] = useState<Recipient[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [offsets, setOffsets] = useState("");
  const [generalOnly, setGeneralOnly] = useState(false);
  const [pending, setPending] = useState<Batch | null>(null);
  const [sent, setSent] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function load(next?: string) {
    if (flight.current || pending) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const base = `/api/v1/reminders/appointment/${encodeURIComponent(appointmentId)}/recipients`;
      const response = await getWithSession(
        next ? `${base}/page/${encodeURIComponent(next)}` : base,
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
        !data ||
        typeof data.ownerId !== "string" ||
        !uuid.test(data.ownerId) ||
        data.revision !== revision ||
        !Array.isArray(data.items) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
        ) ||
        !data.items.every(
          (x: Recipient) =>
            x &&
            typeof x.id === "string" &&
            uuid.test(x.id) &&
            typeof x.assigneeId === "string" &&
            uuid.test(x.assigneeId),
        )
      )
        throw Error();
      if (next && owner.toLowerCase() !== data.ownerId.toLowerCase())
        throw Error();
      const incoming: Recipient[] = data.items;
      const recipientIds = incoming.map((x) => x.assigneeId.toLowerCase());
      if (
        new Set(recipientIds).size !== recipientIds.length ||
        recipientIds.includes(data.ownerId.toLowerCase()) ||
        (next &&
          incoming.some((x) =>
            people.some(
              (old) =>
                old.id.toLowerCase() === x.id.toLowerCase() ||
                old.assigneeId.toLowerCase() === x.assigneeId.toLowerCase(),
            ),
          ))
      )
        throw Error();
      setOwner(data.ownerId.toLowerCase());
      setPeople((old) => (next ? [...old, ...incoming] : incoming));
      setSelected((old) =>
        next
          ? [...old, ...recipientIds]
          : [data.ownerId.toLowerCase(), ...recipientIds],
      );
      setCursor(data.nextCursor);
      setLoaded(true);
    } catch {
      if (turn === generation.current) {
        setLoaded(false);
        setMessage(
          es
            ? "No se pudo cargar la selección actual; vuelve a consultar."
            : "Could not load the current selection; reload it.",
        );
      }
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  function toggle(id: string) {
    setSelected((old) =>
      old.includes(id) ? old.filter((value) => value !== id) : [...old, id],
    );
  }
  function prepare() {
    if (
      !loaded ||
      cursor ||
      !selected.length ||
      pending ||
      !globalThis.crypto?.randomUUID
    ) {
      setMessage(
        es
          ? "Carga todos los destinatarios y selecciona al menos uno."
          : "Load all recipients and select at least one.",
      );
      return;
    }
    const raw = offsets.trim();
    const parts = raw ? raw.split(",").map((value) => value.trim()) : [];
    if (
      (!parts.length && !generalOnly) ||
      parts.length > 20 ||
      parts.some(
        (value) =>
          !/^[0-9]+$/.test(value) ||
          !Number.isSafeInteger(Number(value)) ||
          Number(value) < 1 ||
          Number(value) > 525600,
      )
    ) {
      setMessage(
        es
          ? "Revisa los minutos o confirma solo preferencias generales."
          : "Check the minutes or confirm general preferences only.",
      );
      return;
    }
    const values = parts.map((value) => Number(value) * 60000);
    if (new Set(values).size !== values.length) {
      setMessage(es ? "No repitas intervalos." : "Do not repeat intervals.");
      return;
    }
    const observedRecipientIds = [
      owner,
      ...people.map((person) => person.assigneeId.toLowerCase()),
    ];
    setMessage("");
    setSent(false);
    setPending({
      requestKey: globalThis.crypto.randomUUID(),
      appointmentId,
      revision,
      recipientIds: [...selected],
      observedRecipientIds,
      customOffsetMs: values,
      confirmed: true,
    });
  }
  async function transmit(body: Batch) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setSent(true);
    onPendingChange(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await post("/api/v1/reminders/initial", body);
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.ok) {
        const data = await response.json();
        if (turn !== generation.current) return;
        if (data?.status !== "scheduled") throw Error();
        setPending(null);
        setSent(false);
        onPendingChange(false);
        setLoaded(false);
        setMessage(
          es ? "Selección inicial confirmada." : "Initial selection confirmed.",
        );
        onChanged();
        return;
      }
      if (response.status === 409) {
        const data = await response.json().catch(() => null);
        if (turn !== generation.current) return;
        setPending(null);
        setSent(false);
        onPendingChange(false);
        setLoaded(false);
        setMessage(
          data?.code === "ALREADY_CONFIGURED"
            ? es
              ? "Esta cita ya tiene configuración inicial; los cambios posteriores aún no están disponibles."
              : "This appointment already has initial settings; later changes are not yet available."
            : es
              ? "La selección o los intervalos no se pudieron aplicar."
              : "The selection or intervals could not be applied.",
        );
        return;
      }
      if ([400, 404, 412].includes(response.status)) {
        setPending(null);
        setSent(false);
        onPendingChange(false);
        setLoaded(false);
        setMessage(
          es
            ? "La cita, destinatarios o intervalos cambiaron. Vuelve a consultar."
            : "Appointment, recipients or intervals changed. Reload them.",
        );
        return;
      }
      setMessage(
        es
          ? "Resultado no confirmado o servicio no disponible; reintenta la misma solicitud."
          : "Result unconfirmed or service unavailable; retry the same request.",
      );
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "Resultado no confirmado; reintenta la misma solicitud."
            : "Result unconfirmed; retry the same request.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  return (
    <section>
      <h4>
        {es
          ? "Selección inicial de destinatarios"
          : "Initial recipient selection"}
      </h4>
      {busy && !pending && <LoadingSkeleton shape="detail" locale={locale} />}
      <p>
        {es
          ? "Se seleccionan inicialmente tú y todos los responsables vigentes; puedes cambiar la selección antes de confirmar. Se aplican las preferencias generales de cada persona."
          : "You and all current assignees are initially selected; you may change this before confirmation. Each person's general preferences apply."}
      </p>
      <button
        type="button"
        disabled={busy || !!pending}
        onClick={() => void load()}
      >
        {es ? "Cargar destinatarios" : "Load recipients"}
      </button>
      {owner && (
        <label>
          <input
            type="checkbox"
            disabled={busy || !!pending}
            checked={selected.includes(owner)}
            onChange={() => toggle(owner)}
          />
          {es ? "Para mí" : "For me"}
        </label>
      )}
      <ul>
        {people.map((person) => (
          <li key={person.id}>
            <label>
              <input
                type="checkbox"
                disabled={busy || !!pending}
                checked={selected.includes(person.assigneeId.toLowerCase())}
                onChange={() => toggle(person.assigneeId.toLowerCase())}
              />
              {person.assigneeId}
            </label>
          </li>
        ))}
      </ul>
      {cursor && (
        <button
          type="button"
          disabled={busy || !!pending}
          onClick={() => void load(cursor)}
        >
          {es ? "Cargar más destinatarios" : "Load more recipients"}
        </button>
      )}
      <label>
        {es
          ? "Minutos adicionales, separados por comas (opcional)"
          : "Additional minutes, comma-separated (optional)"}
        <input
          disabled={busy || !!pending}
          value={offsets}
          onChange={(e) => setOffsets(e.target.value)}
        />
      </label>
      {!offsets.trim() && (
        <label>
          <input
            type="checkbox"
            disabled={busy || !!pending}
            checked={generalOnly}
            onChange={(e) => setGeneralOnly(e.target.checked)}
          />
          {es
            ? "Usar solo preferencias generales"
            : "Use general preferences only"}
        </label>
      )}
      {message && <p role="status">{message}</p>}
      {!pending && (
        <button
          type="button"
          disabled={busy || !loaded || !!cursor}
          onClick={prepare}
        >
          {es ? "Revisar selección" : "Review selection"}
        </button>
      )}
      {pending && (
        <div>
          <p>
            {es ? "Destinatarios seleccionados" : "Selected recipients"}:{" "}
            {pending.recipientIds.join(", ")}
          </p>
          <p>
            {es ? "Intervalos adicionales" : "Additional intervals"}:{" "}
            {pending.customOffsetMs.length
              ? pending.customOffsetMs
                  .map((value) => value / 60000)
                  .join(", ") + (es ? " minutos" : " minutes")
              : es
                ? "ninguno"
                : "none"}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void transmit(pending)}
          >
            {sent
              ? es
                ? "Reintentar la misma solicitud"
                : "Retry the same request"
              : es
                ? "Confirmar selección"
                : "Confirm selection"}
          </button>
          {!sent && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setPending(null)}
            >
              {es ? "Volver" : "Back"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
