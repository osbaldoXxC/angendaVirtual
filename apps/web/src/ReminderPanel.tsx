import { LoadingSkeleton } from "./LoadingSkeleton";
import { AssignmentReminderConfirmations } from "./AssignmentReminderConfirmations";
import { InitialReminders } from "./InitialReminders";
import { ReminderDialog } from "./ReminderDialog";
import { useEffect, useRef, useState } from "react";
import { getWithSession, post } from "./http";
import type { Locale } from "./messages";
type Unit = "minutes" | "hours" | "days";
type Offset = { value: string; unit: Unit };
const multiplier: Record<Unit, number> = {
  minutes: 60000,
  hours: 3600000,
  days: 86400000,
};
type Reminder = {
  id: string;
  recipientId: string;
  dueAt: string;
  revision: number;
  processedAt: string | null;
};
type Person = { id: string; assigneeId: string };
type Operation =
  | {
      kind: "create";
      body: {
        appointmentId: string;
        recipientId: string;
        revision: number;
        customOffsetMs: number[];
        confirmed: true;
      };
    }
  | { kind: "cancel"; body: { reminderId: string } };
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const words = {
  "es-MX": {
    title: "Recordatorios",
    disabled: "El envío de recordatorios aún no está habilitado.",
    load: "Cargar recordatorios y destinatarios",
    more: "Más recordatorios",
    morePeople: "Más destinatarios",
    recipient: "Destinatario (identificador)",
    own: "Si tu identificador no aparece, introdúcelo para programar un recordatorio para ti.",
    minutes: "Minutos antes (1 a 525600)",
    prepare: "Revisar creación",
    confirm: "Confirmar creación",
    cancel: "Cancelar recordatorio",
    confirmCancel: "Confirmar cancelación",
    back: "Volver",
    retry: "Reintentar la misma solicitud",
    close: "Cerrar",
    general:
      "También se incluyen las preferencias generales del destinatario; el servidor comprueba las condiciones y la autorización.",
    loading: "Cargando…",
    error: "No se pudo cargar la información. Inténtalo de nuevo.",
    conflict: "La cita cambió. Cierra y vuelve a consultar la cita.",
    invalid:
      "Comprueba el destinatario y los intervalos: enteros distintos entre 1 minuto y 365 días, máximo 20; si no agregas ninguno, confirma el uso de preferencias generales.",
    unavailable:
      "No se pudo completar; puede que el servicio, la protección de recuperación o las condiciones de la cita lo impidan.",
    uncertain:
      "No se pudo confirmar el resultado. Reintenta la misma solicitud.",
    success: "Operación confirmada.",
    limit: "Se supera el límite de recordatorios.",
    configured:
      "Esta cita ya tiene una selección inicial; los cambios posteriores aún no están disponibles.",
    pending: "Pendiente",
    processed: "Procesado",
    review: "Revisa destinatario e intervalo antes de confirmar.",
    empty: "No hay recordatorios.",
  },
  "en-US": {
    title: "Reminders",
    disabled: "Reminder delivery is not enabled yet.",
    load: "Load reminders and recipients",
    more: "More reminders",
    morePeople: "More recipients",
    recipient: "Recipient identifier",
    own: "If your identifier is not listed, enter it to schedule a reminder for yourself.",
    minutes: "Minutes before (1 to 525600)",
    prepare: "Review creation",
    confirm: "Confirm creation",
    cancel: "Cancel reminder",
    confirmCancel: "Confirm cancellation",
    back: "Back",
    retry: "Retry the same request",
    close: "Close",
    general:
      "The recipient's general preferences are also included; the server checks conditions and authorization.",
    loading: "Loading…",
    error: "Could not load the information. Try again.",
    conflict: "The appointment changed. Close and look it up again.",
    invalid:
      "Check the recipient and intervals: distinct whole numbers between 1 minute and 365 days, up to 20; if none are added, confirm use of general preferences.",
    unavailable:
      "Could not complete; the service, recovery protection, or appointment conditions may prevent it.",
    uncertain: "The result could not be confirmed. Retry the same request.",
    success: "Operation confirmed.",
    limit: "The reminder limit was exceeded.",
    configured:
      "This appointment already has an initial selection; later changes are not yet available.",
    pending: "Pending",
    processed: "Processed",
    review: "Review the recipient and interval before confirming.",
    empty: "No reminders.",
  },
};
export function ReminderPanel({
  title,
  startsAt,
  locale,
  appointmentId,
  revision,
  onUnauthorized,
  onClose,
}: {
  title?: string;
  startsAt?: string;
  locale: Locale;
  appointmentId: string;
  revision: number;
  onUnauthorized(): void;
  onClose(): void;
}) {
  const [initialPending, setInitialPending] = useState(false);
  const [assignmentPending, setAssignmentPending] = useState(false);
  const blocked = initialPending || assignmentPending;
  const t = words[locale];
  const [items, setItems] = useState<Reminder[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [peopleCursor, setPeopleCursor] = useState<string | null>(null);
  const [ownerId, setOwnerId] = useState("");
  const [recipient, setRecipient] = useState("");
  const [offsets, setOffsets] = useState<Offset[]>([]);
  const [generalOnly, setGeneralOnly] = useState(false);
  const [pending, setPending] = useState<Operation | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const flight = useRef(false);
  const generation = useRef(0);
  const [status, setStatus] = useState<
    | "loading"
    | "error"
    | "conflict"
    | "invalid"
    | "unavailable"
    | "uncertain"
    | "success"
    | "limit"
    | "configured"
    | null
  >(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function load(kind: "reminders" | "people", next?: string) {
    if (flight.current || pending || blocked) return;
    flight.current = true;
    setBusy(true);
    setStatus("loading");
    const turn = generation.current;
    try {
      const base =
        kind === "reminders"
          ? `/api/v1/reminders/appointment/${appointmentId}`
          : `/api/v1/reminders/appointment/${appointmentId}/recipients`;
      const response = await getWithSession(
        next ? `${base}/page/${next}` : base,
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        setStatus("error");
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.items) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
        ) ||
        (kind === "people" && data.revision !== revision)
      ) {
        setStatus(
          kind === "people" && data.revision !== revision
            ? "conflict"
            : "error",
        );
        return;
      }
      if (kind === "reminders") {
        setItems((old) => (next ? [...old, ...data.items] : data.items));
        setCursor(data.nextCursor);
        setLoaded(true);
      } else {
        if (
          typeof data.ownerId !== "string" ||
          !uuid.test(data.ownerId) ||
          !data.items.every(
            (person: Person) =>
              person &&
              typeof person.id === "string" &&
              uuid.test(person.id) &&
              typeof person.assigneeId === "string" &&
              uuid.test(person.assigneeId),
          )
        ) {
          setStatus("error");
          return;
        }
        setOwnerId(data.ownerId);
        setRecipient((old) => old || data.ownerId);
        setPeople((old) => (next ? [...old, ...data.items] : data.items));
        setPeopleCursor(data.nextCursor);
      }
      setStatus(null);
    } catch {
      if (turn === generation.current) setStatus("error");
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function initial() {
    await load("reminders");
    await load("people");
  }
  function updateOffset(index: number, patch: Partial<Offset>) {
    setOffsets((old) =>
      old.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
  }
  function prepare() {
    if (blocked || status === "conflict") return;
    const values: number[] = [];
    for (const entry of offsets) {
      const value = Number(entry.value);
      const factor = multiplier[entry.unit];
      if (
        !/^\d+$/.test(entry.value) ||
        !Number.isSafeInteger(value) ||
        value < 1 ||
        value > Math.floor(31536000000 / factor)
      ) {
        setStatus("invalid");
        return;
      }
      const milliseconds = value * factor;
      if (
        !Number.isSafeInteger(milliseconds) ||
        milliseconds < 60000 ||
        milliseconds > 31536000000 ||
        values.includes(milliseconds)
      ) {
        setStatus("invalid");
        return;
      }
      values.push(milliseconds);
    }
    if (
      !uuid.test(recipient) ||
      values.length > 20 ||
      (!values.length && !generalOnly)
    ) {
      setStatus("invalid");
      return;
    }
    setStatus(null);
    setSent(false);
    setPending({
      kind: "create",
      body: {
        appointmentId,
        recipientId: recipient,
        revision,
        customOffsetMs: values,
        confirmed: true,
      },
    });
  }
  async function transmit(operation: Operation) {
    if (flight.current || blocked) return;
    flight.current = true;
    setBusy(true);
    setSent(true);
    setStatus(null);
    const turn = generation.current;
    try {
      const response = await post(
        `/api/v1/reminders/${operation.kind}`,
        operation.body,
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (
        (operation.kind === "create" && response.status === 200) ||
        (operation.kind === "cancel" && response.status === 204)
      ) {
        if (operation.kind === "create") {
          const data = await response.json();
          if (data.status !== "scheduled") {
            setStatus("uncertain");
            return;
          }
        }
        setPending(null);
        setStatus("success");
        setLoaded(false);
        setItems([]);
        setCursor(null);
        return;
      }
      if (response.status === 412) {
        setPending(null);
        setStatus("conflict");
        return;
      }
      if (response.status === 409) {
        const data = await response.json().catch(() => null);
        if (turn !== generation.current) return;
        setPending(null);
        setStatus(data?.code === "ALREADY_CONFIGURED" ? "configured" : "limit");
        return;
      }
      if ([400, 403, 404].includes(response.status)) {
        setPending(null);
        setStatus("invalid");
        return;
      }
      setStatus(response.status === 503 ? "unavailable" : "uncertain");
    } catch {
      if (turn === generation.current) setStatus("uncertain");
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  const advanced = (
    <section>
      {!startsAt && <h3>{t.title}</h3>}
      {!pending && !assignmentPending && (
        <InitialReminders
          locale={locale}
          appointmentId={appointmentId}
          revision={revision}
          onUnauthorized={onUnauthorized}
          onPendingChange={setInitialPending}
          onChanged={() => {
            setItems([]);
            setCursor(null);
            setLoaded(false);
          }}
        />
      )}
      {!pending && !initialPending && (
        <AssignmentReminderConfirmations
          locale={locale}
          appointmentId={appointmentId}
          revision={revision}
          onUnauthorized={onUnauthorized}
          onPendingChange={setAssignmentPending}
          onChanged={() => {
            setItems([]);
            setCursor(null);
            setLoaded(false);
          }}
        />
      )}
      <p>{t.disabled}</p>
      <p>{t.general}</p>
      {status && (
        <p
          role={
            status === "loading" || status === "success" ? "status" : "alert"
          }
        >
          {status === "loading" && <LoadingSkeleton shape="detail" />}
          {t[status]}
        </p>
      )}
      <button
        type="button"
        disabled={busy || !!pending || blocked}
        onClick={() => void initial()}
      >
        {t.load}
      </button>
      {loaded && items.length === 0 && <p>{t.empty}</p>}
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            {item.recipientId} · {item.dueAt} ·{" "}
            {item.processedAt ? t.processed : t.pending} · v{item.revision}{" "}
            {!item.processedAt && (
              <button
                type="button"
                disabled={busy || !!pending || blocked}
                onClick={() => {
                  setStatus(null);
                  setSent(false);
                  setPending({ kind: "cancel", body: { reminderId: item.id } });
                }}
              >
                {t.cancel}
              </button>
            )}
          </li>
        ))}
      </ul>
      {cursor && (
        <button
          disabled={busy || !!pending || blocked}
          onClick={() => void load("reminders", cursor)}
        >
          {t.more}
        </button>
      )}
      <p>
        {locale === "es-MX"
          ? "Selecciona al propietario o a un responsable vigente."
          : "Select the owner or a current assignee."}
      </p>
      {ownerId && (
        <button
          type="button"
          disabled={busy || !!pending || blocked}
          onClick={() => setRecipient(ownerId)}
        >
          {locale === "es-MX" ? "Para mí" : "For me"}
        </button>
      )}
      <label>
        {t.recipient}
        <input
          disabled={busy || !!pending || blocked}
          value={recipient}
          onChange={(e) => setRecipient(e.target.value)}
        />
      </label>
      <ul>
        {people.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              disabled={busy || !!pending || blocked}
              onClick={() => setRecipient(p.assigneeId)}
            >
              {p.assigneeId}
            </button>
          </li>
        ))}
      </ul>
      {peopleCursor && (
        <button
          disabled={busy || !!pending || blocked}
          onClick={() => void load("people", peopleCursor)}
        >
          {t.morePeople}
        </button>
      )}
      <fieldset disabled={busy || !!pending || blocked}>
        <legend>
          {locale === "es-MX"
            ? "Intervalos personalizados antes de la cita (hasta 20)"
            : "Custom intervals before the appointment (up to 20)"}
        </legend>
        <p>
          {locale === "es-MX"
            ? "Entre 1 minuto y 365 días; no repitas intervalos equivalentes. Si no agregas intervalos, confirma que deseas usar solo las preferencias generales."
            : "Between 1 minute and 365 days; do not repeat equivalent intervals. If you add no intervals, confirm that you want to use only general preferences."}
        </p>
        {offsets.map((entry, index) => (
          <div key={index}>
            <label>
              {locale === "es-MX" ? "Cantidad" : "Amount"} {index + 1}
              <input
                type="number"
                min="1"
                step="1"
                value={entry.value}
                onChange={(e) => updateOffset(index, { value: e.target.value })}
              />
            </label>
            <label>
              {locale === "es-MX" ? "Unidad" : "Unit"} {index + 1}
              <select
                value={entry.unit}
                onChange={(e) =>
                  updateOffset(index, { unit: e.target.value as Unit })
                }
              >
                <option value="minutes">
                  {locale === "es-MX" ? "Minutos" : "Minutes"}
                </option>
                <option value="hours">
                  {locale === "es-MX" ? "Horas" : "Hours"}
                </option>
                <option value="days">
                  {locale === "es-MX" ? "Días" : "Days"}
                </option>
              </select>
            </label>
            <button
              type="button"
              onClick={() =>
                setOffsets((old) => old.filter((_, i) => i !== index))
              }
              aria-label={
                (locale === "es-MX"
                  ? "Quitar intervalo "
                  : "Remove interval ") +
                (index + 1)
              }
            >
              {locale === "es-MX" ? "Quitar" : "Remove"}
            </button>
          </div>
        ))}
        <button
          type="button"
          disabled={offsets.length >= 20}
          onClick={() => (
            setGeneralOnly(false),
            setOffsets((old) => [...old, { value: "", unit: "minutes" }])
          )}
        >
          {locale === "es-MX" ? "Añadir intervalo" : "Add interval"}
        </button>
        {offsets.length === 0 && (
          <label>
            <input
              type="checkbox"
              checked={generalOnly}
              onChange={(e) => setGeneralOnly(e.target.checked)}
            />
            {locale === "es-MX"
              ? "Usar solo las preferencias generales"
              : "Use general preferences only"}
          </label>
        )}
      </fieldset>
      <button disabled={busy || !!pending || blocked} onClick={prepare}>
        {t.prepare}
      </button>
      {pending && !sent && (
        <div>
          <p>
            {t.review}{" "}
            {pending.kind === "create"
              ? pending.body.recipientId +
                " · " +
                (offsets.length
                  ? offsets
                      .map(
                        (x) =>
                          x.value +
                          " " +
                          (locale === "es-MX"
                            ? x.unit === "minutes"
                              ? "minutos"
                              : x.unit === "hours"
                                ? "horas"
                                : "días"
                            : x.unit),
                      )
                      .join(", ")
                  : locale === "es-MX"
                    ? "solo preferencias generales"
                    : "general preferences only")
              : pending.body.reminderId}
          </p>
          <button disabled={busy} onClick={() => void transmit(pending)}>
            {pending.kind === "create" ? t.confirm : t.confirmCancel}
          </button>
          <button disabled={busy} onClick={() => setPending(null)}>
            {t.back}
          </button>
        </div>
      )}
      {pending && sent && (
        <button disabled={busy} onClick={() => void transmit(pending)}>
          {t.retry}
        </button>
      )}
      {!startsAt && (
        <button disabled={busy || !!pending || blocked} onClick={onClose}>
          {t.close}
        </button>
      )}
    </section>
  );
  return startsAt ? (
    <ReminderDialog
      title={title}
      startsAt={startsAt}
      appointmentId={appointmentId}
      revision={revision}
      locale={locale}
      onClose={onClose}
      onUnauthorized={onUnauthorized}
      locked={busy || !!pending || blocked}
    >
      {advanced}
    </ReminderDialog>
  ) : (
    advanced
  );
}
