import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { post } from "./http";
import type { Locale } from "./messages";

import {
  readReminders,
  dayLabel,
  leadTime,
  type Reminder,
} from "./ReceivedReminders";
import { Glyph } from "./WorkspaceNavigation";
import { AppointmentIcon } from "./AppointmentIcon";
export type OpenAppointment = (
  id: string,
  owner?: string,
  edit?: boolean,
) => void;
export function MyReminders({
  locale,
  onUnauthorized,
  onOpen,
  locked = false,
}: {
  locale: Locale;
  onUnauthorized(): void;
  onOpen: OpenAppointment;
  locked?: boolean;
}) {
  const es = locale === "es-MX";
  const [items, setItems] = useState<Reminder[]>([]);
  const [owners, setOwners] = useState<{ ownerId: string; alias: string }[]>(
    [],
  );
  const [menu, setMenu] = useState<string | null>(null);
  const [scope, setScope] = useState("all");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [cancelMessage, setCancelMessage] = useState("");
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(() => {
    void load();
    return () => {
      generation.current++;
      flight.current = false;
    };
  }, []);
  async function load() {
    if (flight.current || pending) return;
    const turn = ++generation.current;
    const current = () => turn === generation.current;
    flight.current = true;
    setBusy(true);
    setLoaded(false);
    setError(false);
    setItems([]);
    setOwners([]);
    setMenu(null);
    setCancelMessage("");
    try {
      const result = await readReminders(current);
      if (!current()) return;
      setOwners(result.owners);
      setItems(result.items);
      setLoaded(true);
      if (scope !== "mine" && !result.owners.some((o) => o.ownerId === scope))
        setScope("all");
    } catch (error) {
      if (current()) {
        if (error === 401) onUnauthorized();
        else setError(true);
      }
    } finally {
      if (current()) {
        flight.current = false;
        setBusy(false);
      }
    }
  }
  async function cancel() {
    if (!pending || flight.current) return;
    flight.current = true;
    setBusy(true);
    setSent(true);
    setCancelMessage("");
    const turn = generation.current;
    try {
      const response = await post("/api/v1/reminders/cancel", {
        reminderId: pending,
      });
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 204) {
        setItems((old) => old.filter((item) => item.id !== pending));
        setPending(null);
        setSent(false);
        setCancelMessage(
          es ? "Recordatorio cancelado." : "Reminder cancelled.",
        );
        return;
      }
      if ([400, 403, 404].includes(response.status)) {
        setItems((old) => old.filter((r) => r.id !== pending));
        setPending(null);
        setSent(false);
        setCancelMessage(
          es
            ? "El recordatorio ya no está disponible."
            : "The reminder is no longer available.",
        );
        return;
      }
      setCancelMessage(
        es
          ? "Cancelación no confirmada o no disponible. Puedes reintentar la misma solicitud."
          : "Cancellation unconfirmed or unavailable. You can retry the same request.",
      );
    } catch {
      if (turn === generation.current)
        setCancelMessage(
          es
            ? "Resultado no confirmado. Reintenta la misma solicitud."
            : "Result unconfirmed. Retry the same request.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  const visible = items.filter(
    (item) => scope === "all" || (item.owner ?? "mine") === scope,
  );
  const groups = Map.groupBy(visible, (item) => dayLabel(item.dueAt, locale));
  return (
    <section
      className="av-reminder-feed"
      aria-label={es ? "Recordatorios" : "Reminders"}
    >
      <div className="av-feed-bar">
        {owners.length > 0 ? (
          <label>
            <span className="av-icon-label">
              {es ? "Filtrar por agenda" : "Filter by agenda"}
            </span>
            <select
              disabled={busy || !!pending}
              value={scope}
              onChange={(e) => setScope(e.target.value)}
            >
              <option value="all">
                {es ? "Todas las agendas" : "All agendas"}
              </option>
              <option value="mine">{es ? "Mi agenda" : "My agenda"}</option>
              {owners.map((owner) => (
                <option key={owner.ownerId} value={owner.ownerId}>
                  {owner.alias}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <strong>
            {es ? "Próximos recordatorios" : "Upcoming reminders"}
          </strong>
        )}
        <button
          className="av-feed-icon"
          type="button"
          title={es ? "Actualizar" : "Refresh"}
          disabled={busy || !!pending}
          onClick={() => void load()}
        >
          <Glyph name="retry" />
          <span className="av-icon-label">{es ? "Actualizar" : "Refresh"}</span>
        </button>
      </div>
      <p className="av-delivery">
        {es
          ? "Puedes consultarlos aquí. El envío de avisos externos está desactivado."
          : "View reminders here. External delivery is turned off."}
      </p>
      {error && (
        <p role="alert">
          {es
            ? "No se pudieron cargar los recordatorios. Vuelve a intentarlo."
            : "Could not load reminders. Try again."}
        </p>
      )}
      {busy && !pending && (
        <p role="status">
          <LoadingSkeleton shape="list" />
          {es ? "Cargando recordatorios…" : "Loading reminders…"}
        </p>
      )}
      {cancelMessage && <p role="status">{cancelMessage}</p>}
      {loaded && !visible.length && (
        <div className="av-feed-empty">
          <AppointmentIcon name="reminders" />
          <strong>
            {es ? "No hay recordatorios pendientes." : "No pending reminders."}
          </strong>
          <span>
            {es
              ? "Puedes añadir uno desde el detalle de una cita."
              : "Add one from an appointment’s details."}
          </span>
        </div>
      )}
      {Array.from(groups, ([day, rows]) => (
        <div className="av-feed-group" key={day}>
          <h3>{day}</h3>
          <ul>
            {rows.map((item) => (
              <li key={item.id}>
                <div className="av-reminder-row">
                  <button
                    type="button"
                    className="av-feed-row"
                    disabled={!!pending || busy || locked}
                    onClick={() =>
                      onOpen(item.appointmentId, item.owner, false)
                    }
                  >
                    <AppointmentIcon name="reminders" />
                    <span>
                      <time dateTime={item.dueAt}>
                        {new Date(item.dueAt).toLocaleString(locale, {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                      </time>
                      <strong>{item.title}</strong>
                      <small>
                        {item.owner
                          ? (es ? "Asignada por " : "Assigned by ") + item.alias
                          : es
                            ? "Mi agenda"
                            : "My agenda"}{" "}
                        · {leadTime(item, es)}
                      </small>
                    </span>
                    <Glyph name="right" />
                  </button>
                  {!item.owner && !pending && (
                    <button
                      type="button"
                      className="av-feed-icon"
                      aria-expanded={menu === item.id}
                      aria-label={
                        (es ? "Acciones de " : "Actions for ") + item.title
                      }
                      onClick={() => setMenu(menu === item.id ? null : item.id)}
                    >
                      <AppointmentIcon name="more" />
                    </button>
                  )}
                </div>
                {menu === item.id && !pending && !item.owner && (
                  <div className="av-reminder-actions">
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() =>
                        onOpen(item.appointmentId, undefined, true)
                      }
                    >
                      <AppointmentIcon name="edit" />
                      {es ? "Modificar recordatorios" : "Edit reminders"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPending(item.id);
                        setSent(false);
                        setCancelMessage("");
                        setMenu(null);
                      }}
                    >
                      <AppointmentIcon name="cancel" />
                      {es ? "Cancelar recordatorio" : "Cancel reminder"}
                    </button>
                  </div>
                )}
                {pending === item.id && (
                  <div className="av-reminder-actions">
                    <strong>
                      {es
                        ? "¿Cancelar solo este recordatorio? La cita se conserva."
                        : "Cancel just this reminder? The appointment will stay."}
                    </strong>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void cancel()}
                    >
                      {sent
                        ? es
                          ? "Reintentar"
                          : "Retry"
                        : es
                          ? "Confirmar cancelación"
                          : "Confirm cancellation"}
                    </button>
                    {!sent && (
                      <button type="button" onClick={() => setPending(null)}>
                        {es ? "Volver" : "Back"}
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
