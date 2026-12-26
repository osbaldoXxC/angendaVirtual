import { ReassignmentProposal } from "./ReassignmentProposal";
import { useEffect, useId, useRef, useState } from "react";
import { getWithSession } from "./http";
import type { Locale } from "./messages";
import { MyReminders } from "./MyReminders";
import { ReceivedReminders } from "./ReceivedReminders";

type Item = {
  id: string;
  createdAt: string;
  kind:
    | "CHANGE_REQUEST_CREATED"
    | "CHANGE_REQUEST_REJECTED"
    | "CHANGE_REQUEST_WITHDRAWN"
    | "CHANGE_REQUEST_APPLIED"
    | "ASSIGNMENT_REASSIGNED_TO"
    | "ASSIGNMENT_REASSIGNED_FROM"
    | "ASSIGNMENT_REMINDERS_CONFIRMATION_REQUIRED"
    | "ASSIGNMENT_CREATED"
    | "ASSIGNMENT_ACKNOWLEDGED"
    | "ASSIGNMENT_COMPLETED";
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function NotificationInbox({
  active = false,
  locale,
  onUnauthorized,
}: {
  active?: boolean;
  locale: Locale;
  onUnauthorized(): void;
}) {
  const es = locale === "es-MX";
  const headingId = useId();
  const [section, setSection] = useState<"inbox" | "mine" | "assigned">(
    "inbox",
  );
  const [items, setItems] = useState<Item[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [listState, setListState] = useState<
    "idle" | "ready" | "denied" | "error"
  >("idle");
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<{
    id: string;
    appointmentId: string;
    status: string;
    reason: string | null;
    patch: { title?: unknown; reason?: unknown; place?: unknown };
    current: { title: string; reason: string; place: string; version: number };
    versionMatches: boolean;
  } | null>(null);
  const [detailMessage, setDetailMessage] = useState("");
  const [assigned, setAssigned] = useState<{
    title: string;
    startsAt: string;
  } | null>(null);
  const [reminderInfo, setReminderInfo] = useState<{
    appointmentId: string;
    title: string;
    version: number;
  } | null>(null);
  const [progress, setProgress] = useState<{
    appointmentId: string;
    assigneeId: string;
    title: string;
    revision: number;
    currentVersion: number;
  } | null>(null);
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  function clearDetails() {
    setDetail(null);
    setAssigned(null);
    setReminderInfo(null);
    setProgress(null);
    setDetailMessage("");
  }
  function discardInbox(state: "denied" | "error") {
    setItems([]);
    setCursor(null);
    clearDetails();
    setListState(state);
  }
  function handleDenied(status: number) {
    if (status !== 401 && status !== 403) return false;
    discardInbox("denied");
    if (status === 401) onUnauthorized();
    return true;
  }
  useEffect(() => {
    if (active) void load();
  }, [active]);
  async function load(next?: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setListState("idle");
    clearDetails();
    const turn = generation.current;
    try {
      const response = await getWithSession(
        next
          ? `/api/v1/notifications/page/${encodeURIComponent(next)}`
          : "/api/v1/notifications/",
      );
      if (turn !== generation.current) return;
      if (handleDenied(response.status)) return;
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.items) ||
        !data.items.every(
          (item: Item) =>
            typeof item.id === "string" &&
            uuid.test(item.id) &&
            typeof item.createdAt === "string" &&
            Number.isFinite(Date.parse(item.createdAt)) &&
            [
              "CHANGE_REQUEST_CREATED",
              "CHANGE_REQUEST_REJECTED",
              "CHANGE_REQUEST_WITHDRAWN",
              "CHANGE_REQUEST_APPLIED",
              "ASSIGNMENT_REASSIGNED_TO",
              "ASSIGNMENT_REASSIGNED_FROM",
              "ASSIGNMENT_REMINDERS_CONFIRMATION_REQUIRED",
              "ASSIGNMENT_CREATED",
              "ASSIGNMENT_ACKNOWLEDGED",
              "ASSIGNMENT_COMPLETED",
            ].includes(item.kind),
        ) ||
        !(
          data.nextCursor === null ||
          (typeof data.nextCursor === "string" && uuid.test(data.nextCursor))
        )
      )
        throw Error();
      setItems((old) =>
        next
          ? [
              ...old,
              ...data.items.map((item: Item) => ({
                id: item.id,
                createdAt: item.createdAt,
                kind: item.kind,
              })),
            ]
          : data.items.map((item: Item) => ({
              id: item.id,
              createdAt: item.createdAt,
              kind: item.kind,
            })),
      );
      setCursor(data.nextCursor);
      setListState("ready");
    } catch {
      if (turn === generation.current) discardInbox("error");
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function openProgress(id: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    clearDetails();
    const turn = generation.current;
    try {
      const response = await getWithSession(
        `/api/v1/notifications/${encodeURIComponent(id)}/assignment-progress`,
      );
      if (turn !== generation.current) return;
      if (handleDenied(response.status)) return;
      if (response.status === 404) {
        setDetailMessage(
          es
            ? "El detalle ya no está disponible."
            : "The detail is no longer available.",
        );
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        typeof data.appointmentId !== "string" ||
        !uuid.test(data.appointmentId) ||
        typeof data.assigneeId !== "string" ||
        !uuid.test(data.assigneeId) ||
        typeof data.title !== "string" ||
        !Number.isInteger(data.revision) ||
        !Number.isInteger(data.currentVersion)
      )
        throw Error();
      setProgress(data);
    } catch {
      if (turn === generation.current)
        setDetailMessage(
          es ? "No se pudo cargar el detalle." : "Could not load the detail.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function openReminder(id: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    clearDetails();
    const turn = generation.current;
    try {
      const response = await getWithSession(
        `/api/v1/notifications/${encodeURIComponent(id)}/reminder-confirmation`,
      );
      if (turn !== generation.current) return;
      if (handleDenied(response.status)) return;
      if (response.status === 404) {
        setDetailMessage(
          es
            ? "La confirmación ya no está disponible."
            : "The confirmation is no longer available.",
        );
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        typeof data.appointmentId !== "string" ||
        !uuid.test(data.appointmentId) ||
        typeof data.title !== "string" ||
        !Number.isInteger(data.version)
      )
        throw Error();
      setReminderInfo(data);
    } catch {
      if (turn === generation.current)
        setDetailMessage(
          es ? "No se pudo cargar el detalle." : "Could not load the detail.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function openAssigned(id: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    clearDetails();
    const turn = generation.current;
    try {
      const response = await getWithSession(
        `/api/v1/notifications/${encodeURIComponent(id)}/assigned-appointment`,
      );
      if (turn !== generation.current) return;
      if (handleDenied(response.status)) return;
      if (response.status === 404) {
        setDetailMessage(
          es
            ? "El detalle ya no está disponible."
            : "The detail is no longer available.",
        );
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        typeof data.title !== "string" ||
        typeof data.startsAt !== "string" ||
        !Number.isFinite(Date.parse(data.startsAt))
      )
        throw Error();
      setAssigned({ title: data.title, startsAt: data.startsAt });
    } catch {
      if (turn === generation.current)
        setDetailMessage(
          es ? "No se pudo cargar el detalle." : "Could not load the detail.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function openDetail(id: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    clearDetails();
    const turn = generation.current;
    try {
      const response = await getWithSession(
        `/api/v1/notifications/${encodeURIComponent(id)}/change-request`,
      );
      if (turn !== generation.current) return;
      if (handleDenied(response.status)) return;
      if (response.status === 404) {
        setDetailMessage(
          es
            ? "El detalle ya no está disponible."
            : "The detail is no longer available.",
        );
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        typeof data.id !== "string" ||
        typeof data.appointmentId !== "string" ||
        typeof data.status !== "string" ||
        (data.reason !== null && typeof data.reason !== "string") ||
        !data.patch ||
        typeof data.patch !== "object" ||
        Array.isArray(data.patch) ||
        !data.current ||
        typeof data.current.title !== "string" ||
        typeof data.current.reason !== "string" ||
        typeof data.current.place !== "string" ||
        !Number.isInteger(data.current.version) ||
        typeof data.versionMatches !== "boolean"
      )
        throw Error();
      setDetail({
        id: data.id,
        appointmentId: data.appointmentId,
        status: data.status,
        reason: data.reason,
        patch: data.patch,
        current: data.current,
        versionMatches: data.versionMatches,
      });
    } catch {
      if (turn === generation.current)
        setDetailMessage(
          es ? "No se pudo cargar el detalle." : "Could not load the detail.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  const [filter, setFilter] = useState<"all" | "unread" | "recent">("all");
  const [seen, setSeen] = useState<Set<string>>(() => new Set());
  const visible = items.filter(
    (item) =>
      filter === "all" ||
      (filter === "unread"
        ? !seen.has(item.id)
        : Date.parse(item.createdAt) >= Date.now() - 7 * 86400000),
  );
  const inbox = (
    <section className="av-inbox" aria-labelledby={headingId}>
      <div className="av-section-title">
        <h2 id={headingId}>{es ? "Buzón" : "Inbox"}</h2>
        <button type="button" disabled={busy} onClick={() => void load()}>
          {es ? "Actualizar" : "Refresh"}
        </button>
      </div>
      {active && (
        <div className="av-filters">
          {(["all", "unread", "recent"] as const).map((key, i) => (
            <button
              key={key}
              type="button"
              aria-pressed={key === filter}
              onClick={() => {
                clearDetails();
                setFilter(key);
              }}
            >
              {
                (es
                  ? ["Todos", "Sin leer", "Recientes"]
                  : ["All", "Unread", "Recent"])[i]
              }
            </button>
          ))}
        </div>
      )}
      {filter !== "all" && (
        <p>
          {filter === "unread"
            ? es
              ? "Sin abrir en esta vista."
              : "Unopened in this view."
            : es
              ? "Últimos siete días."
              : "Last seven days."}
        </p>
      )}
      {busy && (
        <p role="status">
          {es ? "Cargando notificaciones…" : "Loading notifications…"}
        </p>
      )}
      {listState === "denied" && (
        <p role="alert">
          {es
            ? "No tienes acceso al buzón."
            : "You don’t have access to the inbox."}
        </p>
      )}
      {listState === "error" && (
        <p role="alert">
          {es ? "No se pudo cargar el buzón." : "Could not load the inbox."}
        </p>
      )}
      {listState === "ready" && !visible.length && (
        <p role="status">
          {es ? "No hay notificaciones." : "No notifications."}
        </p>
      )}
      <ul aria-busy={busy}>
        {visible.map((item) => (
          <li
            key={item.id}
            onClickCapture={(e) => {
              if ((e.target as HTMLElement).closest("button"))
                setSeen((current) => new Set(current).add(item.id));
            }}
          >
            {item.kind === "CHANGE_REQUEST_CREATED"
              ? es
                ? "Solicitud nueva"
                : "New request"
              : item.kind === "CHANGE_REQUEST_REJECTED"
                ? es
                  ? "Solicitud rechazada"
                  : "Request rejected"
                : item.kind === "CHANGE_REQUEST_WITHDRAWN"
                  ? es
                    ? "Solicitud retirada"
                    : "Request withdrawn"
                  : item.kind === "CHANGE_REQUEST_APPLIED"
                    ? es
                      ? "Solicitud aprobada"
                      : "Request approved"
                    : item.kind === "ASSIGNMENT_REASSIGNED_TO" ||
                        item.kind === "ASSIGNMENT_CREATED"
                      ? es
                        ? "Nueva asignación"
                        : "New assignment"
                      : item.kind === "ASSIGNMENT_REASSIGNED_FROM"
                        ? es
                          ? "Asignación retirada"
                          : "Assignment removed"
                        : item.kind ===
                            "ASSIGNMENT_REMINDERS_CONFIRMATION_REQUIRED"
                          ? es
                            ? "Confirmación de recordatorios pendiente"
                            : "Reminder confirmation pending"
                          : item.kind === "ASSIGNMENT_ACKNOWLEDGED"
                            ? es
                              ? "Responsable enterado"
                              : "Assignee acknowledged"
                            : es
                              ? "Responsable finalizó"
                              : "Assignee completed"}{" "}
            ·{" "}
            {new Intl.DateTimeFormat(locale, {
              dateStyle: "medium",
              timeStyle: "short",
              hour12: true,
            }).format(new Date(item.createdAt))}
            {item.kind !== "ASSIGNMENT_REASSIGNED_FROM" && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void (item.kind === "ASSIGNMENT_REASSIGNED_TO" ||
                  item.kind === "ASSIGNMENT_CREATED"
                    ? openAssigned(item.id)
                    : item.kind === "ASSIGNMENT_REMINDERS_CONFIRMATION_REQUIRED"
                      ? openReminder(item.id)
                      : item.kind === "ASSIGNMENT_ACKNOWLEDGED" ||
                          item.kind === "ASSIGNMENT_COMPLETED"
                        ? openProgress(item.id)
                        : openDetail(item.id))
                }
              >
                {es ? "Consultar detalle" : "View detail"}
              </button>
            )}
          </li>
        ))}
      </ul>
      {detailMessage && <p role="status">{detailMessage}</p>}
      {assigned && (
        <p>
          {assigned.title} ·{" "}
          {new Intl.DateTimeFormat(locale, {
            dateStyle: "medium",
            timeStyle: "short",
            hour12: true,
          }).format(new Date(assigned.startsAt))}
        </p>
      )}
      {reminderInfo && (
        <p>
          {reminderInfo.title} · {reminderInfo.appointmentId} ·{" "}
          {es ? "Versión" : "Version"} {reminderInfo.version}.{" "}
          {es
            ? "Abre la cita y consulta sus recordatorios para confirmar."
            : "Open the appointment and its reminders to confirm."}
        </p>
      )}
      {progress && (
        <p>
          {es ? "Cita actual" : "Current appointment"}: {progress.title} ·{" "}
          {es ? "Responsable" : "Assignee"}: {progress.assigneeId} ·{" "}
          {es ? "Versión del aviso" : "Event version"}: {progress.revision} ·{" "}
          {es ? "Versión actual" : "Current version"}: {progress.currentVersion}
        </p>
      )}
      {detail && (
        <div>
          <p>
            {es ? "Solicitud" : "Request"}: {detail.id} ·{" "}
            {es ? "Cita" : "Appointment"}: {detail.appointmentId} ·{" "}
            {detail.status}
          </p>
          <p>{detail.reason}</p>
          {!detail.versionMatches && (
            <p role="alert">
              {es
                ? "La cita cambió desde esta solicitud."
                : "The appointment changed since this request."}
            </p>
          )}
          <ReassignmentProposal patch={detail.patch} locale={locale} />
          {(
            [
              ["title", es ? "Título" : "Title"],
              ["reason", es ? "Motivo" : "Reason"],
              ["place", es ? "Lugar" : "Place"],
            ] as const
          ).map(([key, label]) =>
            typeof detail.patch[key] === "string" ? (
              <div key={key}>
                <strong>{label}</strong>
                <p>
                  {es ? "Actual" : "Current"}: {detail.current[key]}
                </p>
                <p>
                  {es ? "Propuesto" : "Proposed"}: {detail.patch[key] as string}
                </p>
              </div>
            ) : null,
          )}
        </div>
      )}
      {cursor && (
        <button type="button" disabled={busy} onClick={() => void load(cursor)}>
          {es ? "Cargar más" : "Load more"}
        </button>
      )}
    </section>
  );

  return (
    <>
      {active && (
        <nav className="av-subnav" aria-label={es ? "Avisos" : "Notifications"}>
          {(["inbox", "mine", "assigned"] as const).map((key, index) => (
            <button
              key={key}
              type="button"
              aria-pressed={section === key}
              onClick={() => {
                clearDetails();
                setSection(key);
              }}
            >
              {
                (es
                  ? ["Buzón", "Mis recordatorios", "Asignados"]
                  : ["Inbox", "My reminders", "Assigned"])[index]
              }
            </button>
          ))}
        </nav>
      )}
      {(!active || section === "inbox") && inbox}
      {(!active || section === "mine") && (
        <MyReminders locale={locale} onUnauthorized={onUnauthorized} />
      )}
      {(!active || section === "assigned") && (
        <ReceivedReminders locale={locale} onUnauthorized={onUnauthorized} />
      )}
    </>
  );
}
