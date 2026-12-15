import { SharedAcknowledge } from "./SharedAcknowledge";
import { SharedComplete } from "./SharedComplete";
import { useEffect, useRef, useState } from "react";
import { getWithSession } from "./http";
import { sharedAgendaMessages } from "./shared-agenda-messages";
import type { Locale } from "./messages";
import { Comments } from "./Comments";
import { DelegatedCreate } from "./DelegatedCreate";
import { CivilAppointments } from "./CivilAppointments";

type Link = { id: string; ownerId: string; role: "OWNER" | "ASSISTANT" };
type Entry = {
  completionReported?: boolean;
  assignmentId?: string;
  assignmentCompletedAt?: string | null;
  id: string;
  ownerId: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  version: number;
  cancelledAt: string | null;
  completedAt: string | null;
  reason?: string;
  place?: string;
  address?: string | null;
  customModalityName?: string | null;
  meetingLink?: string | null;
  phoneNumber?: string | null;
  acknowledgment?: string;
  assignment?: {
    id: string;
    acknowledgment: string;
    completedAt: string | null;
  } | null;
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validCursor = (value: unknown): value is string | null =>
  value === null || (typeof value === "string" && uuid.test(value));

export function SharedAgenda({
  locale,
  onUnauthorized,
}: {
  locale: Locale;
  onUnauthorized(): void;
}) {
  const t = sharedAgendaMessages[locale];
  const [owners, setOwners] = useState<Link[]>([]);
  const [ownersCursor, setOwnersCursor] = useState<string | null>(null);
  const [ownersState, setOwnersState] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [owner, setOwner] = useState("");
  const [view, setView] = useState<"shared" | "assigned">("shared");
  const [items, setItems] = useState<Entry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [detail, setDetail] = useState<Entry | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [actionPending, setActionPending] = useState(false);
  const generation = useRef(0);
  const ownerGeneration = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
      ownerGeneration.current++;
    },
    [],
  );
  async function loadOwners(next?: string) {
    if (actionPending) return;
    const turn = ++ownerGeneration.current;
    setOwnersState("loading");
    generation.current++;
    setOwner("");
    setItems([]);
    setCursor(null);
    setDetail(null);
    setState("idle");
    if (!next) {
      setOwners([]);
      setOwnersCursor(null);
    }
    try {
      const response = await getWithSession(
        next
          ? `/api/v1/assistant-links/page/${next}`
          : "/api/v1/assistant-links/",
      );
      if (turn !== ownerGeneration.current) return;
      if (response.status === 401) {
        setOwners([]);
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        setOwners([]);
        setOwnersCursor(null);
        setOwnersState("error");
        return;
      }
      const data = await response.json();
      if (turn !== ownerGeneration.current) return;
      if (
        !Array.isArray(data.items) ||
        !data.items.every(
          (item: Link) =>
            typeof item?.id === "string" &&
            uuid.test(item.id) &&
            typeof item.ownerId === "string" &&
            uuid.test(item.ownerId) &&
            (item.role === "OWNER" || item.role === "ASSISTANT"),
        ) ||
        !validCursor(data.nextCursor)
      ) {
        setOwners([]);
        setOwnersCursor(null);
        setOwnersState("error");
        return;
      }
      const eligible = data.items.filter(
        (item: Link) => item.role === "ASSISTANT",
      );
      setOwners((old) => (next ? [...old, ...eligible] : eligible));
      setOwnersCursor(data.nextCursor);
      setOwnersState("ready");
    } catch {
      if (turn === ownerGeneration.current) {
        setOwners([]);
        setOwnersCursor(null);
        setOwnersState("error");
      }
    }
  }
  function base(id: string, kind: "shared" | "assigned") {
    return kind === "shared"
      ? `/api/v1/shared-agendas/${id}/appointments`
      : `/api/v1/assigned-appointments/owner/${id}`;
  }
  async function load(id: string, kind: "shared" | "assigned", next?: string) {
    if (actionPending) return;
    if (!uuid.test(id)) return;
    const turn = ++generation.current;
    setState("loading");
    setDetail(null);
    if (!next) {
      setItems([]);
      setCursor(null);
    }
    try {
      const root = base(id, kind);
      const response = await getWithSession(
        next ? `${root}/page/${next}` : root,
      );
      if (turn !== generation.current) return;
      if (response.status === 401) {
        setItems([]);
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        setItems([]);
        setCursor(null);
        setDetail(null);
        setState("error");
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.items) ||
        !data.items.every(
          (item: Entry) =>
            typeof item?.id === "string" &&
            uuid.test(item.id) &&
            item.ownerId === id &&
            typeof item.title === "string" &&
            typeof item.startsAt === "string" &&
            Number.isInteger(item.version),
        ) ||
        !validCursor(data.nextCursor)
      ) {
        setItems([]);
        setCursor(null);
        setState("error");
        return;
      }
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
      setState("ready");
    } catch {
      if (turn === generation.current) {
        setItems([]);
        setCursor(null);
        setDetail(null);
        setState("error");
      }
    }
  }
  function selectScope(id: string, kind: "shared" | "assigned") {
    if (actionPending) return;
    generation.current++;
    setOwner(id);
    setView(kind);
    setItems([]);
    setCursor(null);
    setDetail(null);
    setState("idle");
    if (id) void load(id, kind);
  }
  async function open(id: string) {
    if (actionPending) return;
    if (!uuid.test(id) || !uuid.test(owner)) return;
    const turn = ++generation.current;
    setDetail(null);
    setItems([]);
    setCursor(null);
    setState("loading");
    try {
      const root = base(owner, view);
      const response = await getWithSession(
        view === "shared" ? `${root}/${id}` : `${root}/appointment/${id}`,
      );
      if (turn !== generation.current) return;
      if (response.status === 401) {
        setItems([]);
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        setItems([]);
        setCursor(null);
        setState("error");
        return;
      }
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        data.id !== id ||
        data.ownerId !== owner ||
        !Number.isInteger(data.version) ||
        data.version < 1 ||
        typeof data.title !== "string" ||
        typeof data.startsAt !== "string" ||
        !(data.endsAt === null || typeof data.endsAt === "string") ||
        !(data.cancelledAt === null || typeof data.cancelledAt === "string") ||
        !(data.completedAt === null || typeof data.completedAt === "string") ||
        typeof data.reason !== "string" ||
        typeof data.place !== "string" ||
        !(data.address === null || typeof data.address === "string") ||
        !(data.meetingLink === null || typeof data.meetingLink === "string") ||
        !(data.phoneNumber === null || typeof data.phoneNumber === "string")
      ) {
        setItems([]);
        setCursor(null);
        setState("error");
        return;
      }
      setDetail(data);
      setState("ready");
    } catch {
      if (turn === generation.current) {
        setItems([]);
        setCursor(null);
        setDetail(null);
        setState("error");
      }
    }
  }
  const fmt = (value: string) => {
    const date = new Date(value);
    return Number.isFinite(date.getTime())
      ? new Intl.DateTimeFormat(locale, {
          dateStyle: "medium",
          timeStyle: "short",
          hour12: true,
        }).format(date)
      : "—";
  };
  const ack = detail
    ? view === "assigned"
      ? detail.acknowledgment
      : detail.assignment?.acknowledgment
    : null;
  return (
    <section className="shared-agenda" aria-labelledby="shared-title">
      <h2 id="shared-title">{t.title}</h2>
      <button type="button" onClick={() => void loadOwners()}>
        {t.owners}
      </button>
      {ownersState === "loading" && <p role="status">{t.loading}</p>}
      {ownersState === "error" && <p role="alert">{t.error}</p>}
      {ownersState === "ready" && owners.length === 0 && !ownersCursor && (
        <p>{t.noOwners}</p>
      )}
      {ownersCursor && ownersState === "ready" && (
        <button type="button" onClick={() => void loadOwners(ownersCursor)}>
          {t.more}
        </button>
      )}
      <label>
        {t.owner}
        <select
          value={owner}
          onChange={(event) => selectScope(event.target.value, view)}
        >
          <option value="">{t.selectOwner}</option>
          {owners.map((item) => (
            <option key={item.id} value={item.ownerId}>
              {item.ownerId}
            </option>
          ))}
        </select>
      </label>
      {owner && (
        <CivilAppointments
          key={`civil-${owner}`}
          locale={locale}
          calendarId=""
          ownerId={owner}
          onUnauthorized={onUnauthorized}
        />
      )}
      {owner && (
        <DelegatedCreate
          key={owner}
          locale={locale}
          ownerId={owner}
          onUnauthorized={onUnauthorized}
          onCreated={() => void load(owner, view)}
        />
      )}
      {owner && (
        <>
          <div>
            <button
              type="button"
              aria-pressed={view === "shared"}
              onClick={() => selectScope(owner, "shared")}
            >
              {t.shared}
            </button>{" "}
            <button
              type="button"
              aria-pressed={view === "assigned"}
              onClick={() => selectScope(owner, "assigned")}
            >
              {t.assigned}
            </button>
          </div>
          <p>{t.listLimit}</p>
        </>
      )}
      {state === "loading" && <p role="status">{t.loading}</p>}
      {state === "error" && <p role="alert">{t.error}</p>}
      {state === "ready" && items.length === 0 && !detail && <p>{t.empty}</p>}
      {state === "ready" && (
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => void open(item.id)}>
                {item.title} · {fmt(item.startsAt)}
              </button>
            </li>
          ))}
        </ul>
      )}
      {state === "ready" && cursor && (
        <button type="button" onClick={() => void load(owner, view, cursor)}>
          {t.more}
        </button>
      )}
      {detail && state === "ready" && (
        <article>
          <h3>{detail.title}</h3>
          <p>
            {t.id}: <code>{detail.id}</code>
          </p>
          <p>
            {t.start}: {fmt(detail.startsAt)}
            <br />
            {t.end}: {detail.endsAt ? fmt(detail.endsAt) : t.noEnd}
          </p>
          <p>
            {t.reason}: {detail.reason}
            <br />
            {t.place}: {detail.place}
            {detail.customModalityName && (
              <>
                <br />
                {locale === "es-MX" ? "Modalidad" : "Modality"}:{" "}
                {detail.customModalityName}
              </>
            )}
            {detail.address && (
              <>
                <br />
                {t.address}: {detail.address}
              </>
            )}
            {detail.meetingLink && (
              <>
                <br />
                {locale === "es-MX"
                  ? "Enlace de reunión"
                  : "Meeting link"}: {detail.meetingLink}
              </>
            )}
            {detail.phoneNumber && (
              <>
                <br />
                {locale === "es-MX" ? "Teléfono" : "Phone number"}:{" "}
                {detail.phoneNumber}
              </>
            )}
          </p>
          {detail.cancelledAt && <p>{t.cancelled}</p>}
          {(detail.completedAt || detail.completionReported) && (
            <p>{t.completed}</p>
          )}
          <p>
            {ack === "pending"
              ? t.pending
              : ack === "acknowledged"
                ? t.acknowledged
                : ack === "unavailable"
                  ? t.unavailable
                  : t.notAssigned}
          </p>
          {ack === "pending" &&
            (() => {
              const assignmentId =
                view === "assigned"
                  ? detail.assignmentId
                  : detail.assignment?.id;
              return assignmentId && uuid.test(assignmentId) ? (
                <SharedAcknowledge
                  key={assignmentId + "-" + detail.version}
                  locale={locale}
                  assignmentId={assignmentId}
                  revision={detail.version}
                  onUnauthorized={onUnauthorized}
                  onPendingChange={setActionPending}
                  onScopeLost={() => {
                    generation.current++;
                    setDetail(null);
                    setItems([]);
                    setCursor(null);
                    setState("error");
                  }}
                  onAcknowledged={() => {
                    setDetail((current) =>
                      current &&
                      current.id === detail.id &&
                      current.version === detail.version
                        ? view === "assigned"
                          ? { ...current, acknowledgment: "acknowledged" }
                          : {
                              ...current,
                              assignment: current.assignment
                                ? {
                                    ...current.assignment,
                                    acknowledgment: "acknowledged",
                                  }
                                : null,
                            }
                        : current,
                    );
                  }}
                />
              ) : (
                <p>{t.ackHint}</p>
              );
            })()}
          {(view === "assigned"
            ? detail.assignmentCompletedAt
            : detail.assignment?.completedAt) && (
            <p>
              {locale === "es-MX"
                ? "Tu asignación está finalizada."
                : "Your assignment is complete."}
            </p>
          )}
          {ack === "acknowledged" &&
            !detail.cancelledAt &&
            !detail.completedAt &&
            !detail.completionReported &&
            (() => {
              const assignmentId =
                view === "assigned"
                  ? detail.assignmentId
                  : detail.assignment?.id;
              const completed =
                view === "assigned"
                  ? detail.assignmentCompletedAt
                  : detail.assignment?.completedAt;
              if (
                completed !== null ||
                !assignmentId ||
                !uuid.test(assignmentId)
              )
                return null;
              return (
                <SharedComplete
                  key={assignmentId + "-" + detail.version}
                  locale={locale}
                  assignmentId={assignmentId}
                  revision={detail.version}
                  onUnauthorized={onUnauthorized}
                  onPendingChange={setActionPending}
                  onScopeLost={() => {
                    generation.current++;
                    setDetail(null);
                    setItems([]);
                    setCursor(null);
                    setState("error");
                  }}
                  onCompleted={(completedAt, allCompleted) => {
                    setDetail((current) =>
                      current &&
                      current.id === detail.id &&
                      current.version === detail.version
                        ? {
                            ...current,
                            ...(allCompleted
                              ? { completionReported: true }
                              : {}),
                            ...(view === "assigned"
                              ? { assignmentCompletedAt: completedAt }
                              : {
                                  assignment: current.assignment
                                    ? { ...current.assignment, completedAt }
                                    : null,
                                }),
                          }
                        : current,
                    );
                  }}
                />
              );
            })()}
          <Comments
            key={`${owner}-${detail.id}-${detail.version}`}
            locale={locale}
            appointmentId={detail.id}
            appointmentVersion={detail.version}
            onUnauthorized={onUnauthorized}
            onScopeLost={() => {
              generation.current++;
              setDetail(null);
              setItems([]);
              setCursor(null);
              setState("error");
            }}
          />
        </article>
      )}
    </section>
  );
}
