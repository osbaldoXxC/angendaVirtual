import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { getWithSession, post } from "./http";
import type { Locale } from "./messages";

type Reminder = { id: string; dueAt: string };
type Item = { assignmentId: string; assigneeId: string; reminders: Reminder[] };
type Pending = {
  assignmentId: string;
  requestKey: string;
  revision: number;
  customOffsetMs: number[];
  mode: "CONFIGURE" | "NONE" | "KEEP";
  observedReminders?: Reminder[];
  confirmed: true;
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function AssignmentReminderConfirmations({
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
  const [items, setItems] = useState<Item[]>([]),
    [minutes, setMinutes] = useState(""),
    [general, setGeneral] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [pending, setPending] = useState<Pending | null>(null),
    [sent, setSent] = useState(false);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  async function load() {
    if (flight.current || pending) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await getWithSession(
        `/api/v1/reminders/appointment/${encodeURIComponent(appointmentId)}/pending-assignment-confirmations`,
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
        data.revision !== revision ||
        !Array.isArray(data.items) ||
        !data.items.every(
          (x: Item) =>
            uuid.test(x.assignmentId) &&
            uuid.test(x.assigneeId) &&
            Array.isArray(x.reminders) &&
            x.reminders.length <= 20 &&
            x.reminders.every(
              (r) =>
                typeof r.id === "string" &&
                uuid.test(r.id) &&
                typeof r.dueAt === "string" &&
                Number.isFinite(Date.parse(r.dueAt)),
            ),
        )
      )
        throw Error();
      setItems(data.items);
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "No se pudo consultar; vuelve a cargar la cita."
            : "Could not load; reload the appointment.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  function prepare(item: Item, mode: "CONFIGURE" | "NONE" | "KEEP") {
    const parts =
      mode === "CONFIGURE" && minutes.trim()
        ? minutes.split(",").map((s) => s.trim())
        : [];
    if (
      (mode === "CONFIGURE" && !parts.length && !general) ||
      parts.length > 20 ||
      parts.some(
        (x) =>
          !/^[1-9]\d*$/.test(x) ||
          !Number.isSafeInteger(Number(x)) ||
          Number(x) > 525600,
      ) ||
      new Set(parts.map(Number)).size !== parts.length ||
      !globalThis.crypto?.randomUUID
    ) {
      setMessage(
        es
          ? "Revisa los intervalos o confirma el uso de preferencias generales."
          : "Check offsets or confirm the use of general preferences.",
      );
      return;
    }
    setMessage("");
    setSent(false);
    setPending({
      assignmentId: item.assignmentId,
      requestKey: crypto.randomUUID(),
      revision,
      customOffsetMs: parts.map((x) => Number(x) * 60000),
      mode,
      ...(mode === "KEEP"
        ? { observedReminders: item.reminders.map((r) => ({ ...r })) }
        : {}),
      confirmed: true,
    });
    onPendingChange(true);
  }
  async function save() {
    if (!pending || flight.current) return;
    flight.current = true;
    setBusy(true);
    setSent(true);
    const turn = generation.current;
    try {
      const response = await post(
        "/api/v1/reminders/confirm-assignment",
        pending,
      );
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.ok) {
        const data = await response.json();
        if (turn !== generation.current) return;
        if (
          data.status !==
          (pending.mode === "NONE"
            ? "without-reminders"
            : pending.mode === "KEEP"
              ? "preserved"
              : "scheduled")
        )
          throw Error();
        setItems((old) =>
          old.filter((x) => x.assignmentId !== pending.assignmentId),
        );
        setPending(null);
        onPendingChange(false);
        setMessage(es ? "Selección confirmada." : "Selection confirmed.");
        onChanged();
        return;
      }
      if ([400, 404, 409, 412].includes(response.status)) {
        setPending(null);
        onPendingChange(false);
        setMessage(
          es
            ? "La cita cambió o la configuración no está disponible. Vuelve a consultarla."
            : "The appointment changed or this configuration is unavailable. Reload it.",
        );
        return;
      }
      throw Error();
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "Resultado incierto; reintenta la misma solicitud."
            : "Result uncertain; retry the same request.",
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
          ? "Recordatorios para nuevos responsables"
          : "Reminders for new assignees"}
      </h4>
      {busy && !pending && <LoadingSkeleton shape="list" locale={locale} />}
      <p>
        {es
          ? "Confirma por separado si se usarán sus preferencias generales y los intervalos adicionales. No activa envíos."
          : "Confirm their general preferences and any additional intervals. Delivery remains disabled."}
      </p>
      <button
        type="button"
        disabled={busy || !!pending}
        onClick={() => void load()}
      >
        {es
          ? "Consultar confirmaciones pendientes"
          : "Load pending confirmations"}
      </button>
      {message && <p role="status">{message}</p>}
      {items.length > 0 && !pending && (
        <>
          <label>
            {es
              ? "Minutos adicionales, separados por comas"
              : "Additional minutes, comma-separated"}
            <input
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
            />
          </label>
          {!minutes.trim() && (
            <label>
              <input
                type="checkbox"
                checked={general}
                onChange={(e) => setGeneral(e.target.checked)}
              />
              {es
                ? "Usar solo preferencias generales"
                : "Use general preferences only"}
            </label>
          )}
          {items.map((item) => (
            <div key={item.assignmentId}>
              {item.assigneeId}{" "}
              <button
                type="button"
                disabled={busy}
                onClick={() => prepare(item, "CONFIGURE")}
              >
                {es ? "Revisar recordatorios" : "Review reminders"}
              </button>{" "}
              <button
                type="button"
                disabled={busy}
                onClick={() => prepare(item, "NONE")}
              >
                {es ? "Sin recordatorios" : "No reminders"}
              </button>
              {item.reminders.length > 0 && (
                <>
                  <ul>
                    {item.reminders.map((r) => (
                      <li key={r.id}>
                        {new Intl.DateTimeFormat(locale, {
                          dateStyle: "medium",
                          timeStyle: "short",
                          hour12: true,
                        }).format(new Date(r.dueAt))}
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => prepare(item, "KEEP")}
                  >
                    {es ? "Conservar estos avisos" : "Keep these reminders"}
                  </button>
                </>
              )}
            </div>
          ))}
        </>
      )}
      {pending && (
        <>
          <p>
            {es ? "Confirma la selección para" : "Confirm selection for"}{" "}
            {
              items.find((item) => item.assignmentId === pending.assignmentId)
                ?.assigneeId
            }
            :{" "}
            {pending.mode === "NONE"
              ? es
                ? "sin recordatorios"
                : "no reminders"
              : pending.mode === "KEEP"
                ? es
                  ? "conservar los avisos mostrados"
                  : "keep the displayed reminders"
                : pending.customOffsetMs.length
                  ? pending.customOffsetMs.map((n) => n / 60000).join(", ")
                  : es
                    ? "solo preferencias generales"
                    : "general preferences only"}
          </p>
          {pending.mode === "KEEP" && (
            <ul>
              {pending.observedReminders?.map((r) => (
                <li key={r.id}>
                  {new Intl.DateTimeFormat(locale, {
                    dateStyle: "medium",
                    timeStyle: "short",
                    hour12: true,
                  }).format(new Date(r.dueAt))}
                </li>
              ))}
            </ul>
          )}
          <button type="button" disabled={busy} onClick={() => void save()}>
            {sent
              ? es
                ? "Reintentar"
                : "Retry"
              : es
                ? "Confirmar"
                : "Confirm"}
          </button>
          {!sent && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setPending(null);
                onPendingChange(false);
              }}
            >
              {es ? "Volver" : "Back"}
            </button>
          )}
        </>
      )}
    </section>
  );
}
