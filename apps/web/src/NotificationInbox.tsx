import { ChangeSchedule } from "./ChangeSchedule";
import { ViewPositionContext } from "./view-position";
import { useContext } from "react";
import { LoadingSkeleton } from "./LoadingSkeleton";
import { ReassignmentProposal } from "./ReassignmentProposal";
import { useEffect, useId, useRef, useState } from "react";
import { getWithSession } from "./http";
import type { Locale } from "./messages";
import { MyReminders } from "./MyReminders";
import type { OpenAppointment } from "./MyReminders";
import { Glyph } from "./WorkspaceNavigation";
import { AppointmentIcon } from "./AppointmentIcon";
import { collaborationListMessages } from "./collaboration-list-messages";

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
  expectedUnread = 0,
  visiblePage = true,
  onOpen,
  onSettings,
  onRequest,
  locked,
  readIds,
  onCount,
  locale,
  onUnauthorized,
}: {
  active?: boolean;
  expectedUnread?: number;
  visiblePage?: boolean;
  onOpen?: OpenAppointment;
  onSettings?(): void;
  onRequest?(id: string): void;
  locked?: boolean;
  readIds?: Set<string>;
  onCount?(count: number): void;
  locale: Locale;
  onUnauthorized(): void;
}) {
  const es = locale === "es-MX";
  const headingId = useId();
  const position = useContext(ViewPositionContext);
  const [section, setSection] = useState<"inbox" | "reminders">(
    position?.alerts ?? "inbox",
  );
  const [items, setItems] = useState<Item[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [listState, setListState] = useState<
    "idle" | "ready" | "denied" | "error"
  >("idle");
  const [loadingList, setLoadingList] = useState(false);
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<{
    id: string;
    appointmentId: string;
    status: string;
    reason: string | null;
    targetAlias?: string;
    patch: {
      schedule?: unknown;
      title?: unknown;
      reason?: unknown;
      place?: unknown;
    };
    current: {
      startsAt?: string;
      endsAt?: string | null;
      timeZone?: string;
      title: string;
      reason: string;
      place: string;
      version: number;
    };
    versionMatches: boolean;
  } | null>(null);
  const [detailMessage, setDetailMessage] = useState("");
  const [assigned, setAssigned] = useState<{
    id?: string;
    ownerId?: string;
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
  const [filter, setFilter] = useState<"all" | "unread">(
    position?.filter ?? "all",
  );
  useEffect(() => {
    if (position) {
      position.alerts = section;
      position.filter = filter;
    }
  }, [position, section, filter]);
  const localSeen = useRef(new Set<string>());
  const seen = readIds ?? localSeen.current;
  const [selected, setSelected] = useState("");
  function mark(id: string) {
    seen.add(id);
    setSelected(id);
    onCount?.(items.filter((item) => !seen.has(item.id)).length);
  }
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
      flight.current = false;
    },
    [],
  );
  function clearDetails() {
    setSelected("");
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
    onCount?.(0);
  }
  function handleDenied(status: number) {
    if (status !== 401 && status !== 403) return false;
    discardInbox("denied");
    if (status === 401) onUnauthorized();
    return true;
  }
  useEffect(() => {
    if (active && section === "inbox") void load();
  }, [active, section]);
  // Returning to a mounted inbox needs a read only when the badge changed.
  useEffect(() => {
    if (
      active &&
      visiblePage &&
      section === "inbox" &&
      listState === "ready" &&
      expectedUnread > items.filter((row) => !seen.has(row.id)).length
    )
      void load();
  }, [visiblePage, expectedUnread]);
  async function load(next?: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setLoadingList(true);
    if (listState !== "ready") setListState("idle");
    clearDetails();
    const turn = generation.current;
    try {
      const batch: Item[] = [];
      const visited = new Set<string>();
      let after = next;
      do {
        const response = await getWithSession(
          after
            ? `/api/v1/notifications/page/${encodeURIComponent(after)}`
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
        for (const { id, kind, createdAt } of data.items)
          batch.push({ id, kind, createdAt });
        after = data.nextCursor;
        if (after && visited.has(after)) throw Error();
        if (after) visited.add(after);
      } while (active && after);
      const all = Array.from(
        new Map(
          [...(next ? items : []), ...batch].map((row) => [row.id, row]),
        ).values(),
      ).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      setItems(all);
      setCursor(after ?? null);
      onCount?.(all.filter((row) => !seen.has(row.id)).length);
      setListState("ready");
    } catch {
      if (turn === generation.current) discardInbox("error");
    } finally {
      if (turn === generation.current) {
        flight.current = false;
        setLoadingList(false);
        setBusy(false);
      }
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
      mark(id);
      setProgress(data);
    } catch {
      if (turn === generation.current)
        setDetailMessage(
          es ? "No se pudo cargar el detalle." : "Could not load the detail.",
        );
    } finally {
      if (turn === generation.current) {
        flight.current = false;
        setBusy(false);
      }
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
      mark(id);
      setReminderInfo(data);
    } catch {
      if (turn === generation.current)
        setDetailMessage(
          es ? "No se pudo cargar el detalle." : "Could not load the detail.",
        );
    } finally {
      if (turn === generation.current) {
        flight.current = false;
        setBusy(false);
      }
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
      mark(id);
      setAssigned({
        id: data.id,
        ownerId: data.ownerId,
        title: data.title,
        startsAt: data.startsAt,
      });
    } catch {
      if (turn === generation.current)
        setDetailMessage(
          es ? "No se pudo cargar el detalle." : "Could not load the detail.",
        );
    } finally {
      if (turn === generation.current) {
        flight.current = false;
        setBusy(false);
      }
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
      mark(id);
      setDetail({
        targetAlias:
          typeof data.targetAlias === "string" ? data.targetAlias : undefined,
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
      if (turn === generation.current) {
        flight.current = false;
        setBusy(false);
      }
    }
  }
  const visible = items.filter(
    (item) => filter === "all" || !seen.has(item.id),
  );
  const refresh = es ? "Actualizar" : "Refresh";
  const t = collaborationListMessages[locale];
  const status: Record<string, string> = {
    PENDING: t.pending,
    APPLIED: t.applied,
    REJECTED: t.rejected,
    WITHDRAWN: t.withdrawn,
    EXPIRED: t.expired,
    STALE: t.stale,
    CANCELLED: t.cancelled,
  };
  const detailRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (active && (selected || detailMessage)) detailRef.current?.focus();
  }, [active, selected, detailMessage]);
  const missing =
    !loadingList ||
    !!cursor ||
    expectedUnread > items.filter((row) => !seen.has(row.id)).length;
  const inbox = (
    <section className="av-inbox" aria-labelledby={headingId}>
      <h2 className="av-icon-label" id={headingId}>
        {es ? "Buzón" : "Inbox"}
      </h2>
      <div className="av-feed-bar">
        {active && (
          <div className="av-filters">
            {(["all", "unread"] as const).map((key) => (
              <button
                key={key}
                type="button"
                disabled={busy}
                aria-pressed={filter === key}
                onClick={() => {
                  setFilter(key);
                  clearDetails();
                }}
              >
                {key === "all"
                  ? es
                    ? "Todas"
                    : "All"
                  : es
                    ? "Sin leer"
                    : "Unread"}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          className="av-feed-icon"
          title={refresh}
          disabled={busy}
          onClick={() => void load()}
        >
          <Glyph name="retry" />
          <span className="av-icon-label">{refresh}</span>
        </button>
      </div>
      {busy && (
        <p role="status" className={missing ? undefined : "av-skeleton-label"}>
          {missing && (
            <LoadingSkeleton shape={loadingList ? "event" : "detail"} />
          )}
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
      {listState === "ready" && !visible.length && !selected && active && (
        <div className="av-feed-empty" role="status">
          <Glyph name="alerts" />
          <strong>{es ? "Estás al día" : "All caught up"}</strong>
          <span>
            {es
              ? "No tienes notificaciones pendientes."
              : "You have no pending notifications."}
          </span>
        </div>
      )}
      {listState === "ready" && !visible.length && !active && (
        <p role="status">
          {es ? "No hay notificaciones." : "No notifications."}
        </p>
      )}
      <ul aria-busy={busy} className="av-notice-list">
        {visible.map((item) => (
          <li
            key={item.id}
            data-unread={!seen.has(item.id)}
            data-selected={selected === item.id}
          >
            <button
              type="button"
              className="av-feed-row"
              aria-description={
                !seen.has(item.id) ? (es ? "Sin leer" : "Unread") : undefined
              }
              disabled={busy}
              onClick={() => {
                if (item.kind === "ASSIGNMENT_REASSIGNED_FROM") {
                  clearDetails();
                  mark(item.id);
                  setDetailMessage(
                    es
                      ? "Ya no tienes esta asignación."
                      : "You no longer have this assignment.",
                  );
                  return;
                }
                void (item.kind === "ASSIGNMENT_REASSIGNED_TO" ||
                item.kind === "ASSIGNMENT_CREATED"
                  ? openAssigned(item.id)
                  : item.kind === "ASSIGNMENT_REMINDERS_CONFIRMATION_REQUIRED"
                    ? openReminder(item.id)
                    : item.kind === "ASSIGNMENT_ACKNOWLEDGED" ||
                        item.kind === "ASSIGNMENT_COMPLETED"
                      ? openProgress(item.id)
                      : openDetail(item.id));
              }}
            >
              <AppointmentIcon
                name={
                  item.kind.startsWith("CHANGE")
                    ? "comments"
                    : item.kind === "ASSIGNMENT_REMINDERS_CONFIRMATION_REQUIRED"
                      ? "reminders"
                      : "assign"
                }
              />
              <span>
                <strong>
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
                                    : "Assignee completed"}
                </strong>
                <time dateTime={item.createdAt}>
                  {new Date(item.createdAt).toLocaleString(locale, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </time>
              </span>
              <span className="av-icon-label">
                {es ? "Consultar detalle" : "View detail"}
              </span>
              <Glyph name="right" />
            </button>
          </li>
        ))}
      </ul>
      <div
        ref={detailRef}
        tabIndex={-1}
        className="av-notice-detail"
        aria-live="polite"
      >
        {detailMessage && <p role="status">{detailMessage}</p>}
        {assigned && (
          <p>
            {assigned.title} ·{" "}
            {new Intl.DateTimeFormat(locale, {
              dateStyle: "medium",
              timeStyle: "short",
              hour12: true,
            }).format(new Date(assigned.startsAt))}
            {onOpen &&
              assigned.id &&
              assigned.ownerId &&
              uuid.test(assigned.id) &&
              uuid.test(assigned.ownerId) && (
                <button
                  disabled={locked}
                  type="button"
                  onClick={() => onOpen(assigned.id!, assigned.ownerId!)}
                >
                  {es ? "Ver cita" : "View appointment"}
                </button>
              )}
          </p>
        )}
        {reminderInfo && (
          <p>
            {reminderInfo.title}
            {onOpen && (
              <button
                disabled={locked}
                type="button"
                onClick={() =>
                  onOpen(reminderInfo.appointmentId, undefined, true)
                }
              >
                {es ? "Ver recordatorios" : "View reminders"}
              </button>
            )}
          </p>
        )}
        {progress && (
          <p>
            {progress.title}{" "}
            {progress.revision !== progress.currentVersion &&
              (es
                ? "La cita cambió desde este aviso."
                : "The appointment has changed since this notification.")}
            {onOpen && (
              <button
                type="button"
                disabled={locked}
                onClick={() => onOpen(progress.appointmentId)}
              >
                {es ? "Ver cita" : "View appointment"}
              </button>
            )}
          </p>
        )}
        {detail && (
          <div>
            <p>
              <strong>{detail.current.title}</strong> ·{" "}
              {status[detail.status] ?? t.requests}
              {onRequest && uuid.test(detail.id) && (
                <button type="button" onClick={() => onRequest(detail.id)}>
                  {es ? "Ver solicitud" : "View request"}
                </button>
              )}
            </p>
            <p>{detail.reason}</p>
            {!detail.versionMatches && (
              <p role="alert">
                {es
                  ? "La cita cambió desde esta solicitud."
                  : "The appointment changed since this request."}
              </p>
            )}
            <ChangeSchedule
              current={detail.current}
              proposed={detail.patch.schedule}
              locale={locale}
            />
            <ReassignmentProposal
              targetAlias={detail.targetAlias}
              patch={detail.patch}
              locale={locale}
            />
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
                    {es ? "Propuesto" : "Proposed"}:{" "}
                    {detail.patch[key] as string}
                  </p>
                </div>
              ) : null,
            )}
          </div>
        )}
      </div>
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
        <nav
          className="av-subnav team-tabs"
          aria-label={es ? "Avisos" : "Notifications"}
        >
          {(["inbox", "reminders"] as const).map((key) => (
            <button
              type="button"
              key={key}
              aria-pressed={section === key}
              onClick={() => {
                if (key === section) return;
                generation.current++;
                flight.current = false;
                setBusy(false);
                setLoadingList(false);
                setCursor(null);
                clearDetails();
                setItems([]);
                setListState("idle");
                setSection(key);
              }}
            >
              <AppointmentIcon
                name={key === "inbox" ? "comments" : "reminders"}
              />
              {key === "inbox"
                ? es
                  ? "Notificaciones"
                  : "Notifications"
                : es
                  ? "Recordatorios"
                  : "Reminders"}
            </button>
          ))}
          {onSettings && (
            <button
              type="button"
              className="av-feed-icon"
              aria-label={es ? "Configurar recordatorios" : "Reminder settings"}
              title={es ? "Configurar recordatorios" : "Reminder settings"}
              onClick={onSettings}
            >
              <Glyph name="settings" />
            </button>
          )}
        </nav>
      )}
      {section === "inbox"
        ? inbox
        : onOpen && (
            <MyReminders
              locale={locale}
              onUnauthorized={onUnauthorized}
              onOpen={onOpen}
              locked={locked}
            />
          )}
    </>
  );
}
