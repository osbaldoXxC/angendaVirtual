import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { appointmentIconLabel } from "./AppointmentIcon";
import { getWithSession } from "./http";
import type { Locale } from "./messages";

type Snapshot = Record<string, unknown>;
type Entry = { actorId: string; occurredAt: string };
type Revision = Entry & {
  version: number;
  operation: string;
  categoryNames: string[] | null;
  snapshot: Snapshot;
};
type Correction = Entry & {
  revision: number;
  previousContent: Snapshot;
  correctedContent: Snapshot;
  justification: string;
};
type Page<T> = { items: T[]; nextCursor: number | null };
type History = {
  revisions: Page<Revision>;
  corrections: Page<Correction>;
  completion: Entry | null;
};
const blankHistory: History = {
  revisions: { items: [], nextCursor: null },
  corrections: { items: [], nextCursor: null },
  completion: null,
};
const operations: Record<string, [string, string]> = {
  CREATE: ["Cita creada", "Appointment created"],
  EDIT: ["Cita editada", "Appointment edited"],
  CANCEL: ["Cita cancelada", "Appointment cancelled"],
  COMPLETE: ["Cita realizada", "Appointment completed"],
  DELETE: ["Cita eliminada", "Appointment deleted"],
  RESTORE: ["Cita restaurada", "Appointment restored"],
  ASSIGN: ["Responsable asignado", "Assignee added"],
  REMOVE_ASSIGNMENT: ["Responsable retirado", "Assignee removed"],
  SHARE: ["Cita compartida", "Appointment shared"],
  PRIVATIZE: ["Cita marcada como privada", "Appointment made private"],
  CATEGORIES: ["Categorías actualizadas", "Categories updated"],
};
const fields = [
  ["title", "Título", "Title"],
  ["reason", "Motivo", "Reason"],
  ["place", "Lugar", "Place"],
  ["address", "Dirección", "Address"],
  ["custom_modality_name", "Modalidad", "Modality"],
  ["modality", "Tipo de modalidad", "Modality type"],
  ["meeting_link", "Enlace", "Meeting link"],
  ["phone_number", "Teléfono", "Phone"],
  ["time_zone", "Zona horaria", "Time zone"],
  ["start_date", "Fecha de inicio", "Start date"],
  ["end_date", "Fecha de fin", "End date"],
  ["busy", "Bloquea disponibilidad", "Blocks availability"],
  ["visibility", "Visibilidad", "Visibility"],
  ["priority", "Prioridad", "Priority"],
  ["categories", "Categorías", "Categories"],
] as const;
const labels: Record<string, [string, string]> = {
  true: ["Sí", "Yes"],
  false: ["No", "No"],
  ONLINE: ["En línea", "Online"],
  IN_PERSON: ["Presencial", "In person"],
  VIRTUAL: ["Virtual", "Virtual"],
  PHONE: ["Telefónica", "By phone"],
  PRIVATE: ["Privada", "Private"],
  SHARED: ["Compartida", "Shared"],
  NORMAL: ["Normal", "Normal"],
  URGENT: ["Urgente", "Urgent"],
};
const record = (value: unknown): value is Snapshot =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const dateValue = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value));
const isEntry = (value: Snapshot) =>
  typeof value.actorId === "string" && dateValue(value.occurredAt);

function readPage<T>(
  value: unknown,
  valid: (item: Snapshot) => boolean,
): Page<T> {
  if (
    !record(value) ||
    !Array.isArray(value.items) ||
    !(
      value.nextCursor === null ||
      (typeof value.nextCursor === "number" &&
        Number.isSafeInteger(value.nextCursor) &&
        value.nextCursor > 0)
    ) ||
    !value.items.every((item) => record(item) && valid(item))
  )
    throw Error("Invalid history");
  return value as Page<T>;
}

function revisionPage(value: unknown, civil: boolean) {
  return readPage<Revision>(
    value,
    (item) =>
      isEntry(item) &&
      Number.isInteger(item.version) &&
      typeof item.operation === "string" &&
      record(item.snapshot) &&
      (item.categoryNames === null
        ? !civil
        : Array.isArray(item.categoryNames) &&
          item.categoryNames.every((name) => typeof name === "string")),
  );
}

function correctionPage(value: unknown) {
  return readPage<Correction>(
    value,
    (item) =>
      isEntry(item) &&
      Number.isInteger(item.revision) &&
      typeof item.justification === "string" &&
      [item.previousContent, item.correctedContent].every(
        (content) =>
          record(content) &&
          typeof content.title === "string" &&
          typeof content.reason === "string" &&
          typeof content.place === "string",
      ),
  );
}

function readCompletion(value: unknown): Entry | null {
  if (!record(value)) throw Error("Invalid completion");
  const entry = value.completion;
  if (entry === null) return null;
  if (
    !record(entry) ||
    !dateValue(entry.completedAt) ||
    typeof entry.actorId !== "string"
  )
    throw Error("Invalid completion");
  return { occurredAt: entry.completedAt, actorId: entry.actorId };
}

function dateTime(value: unknown, locale: Locale, timeZone: unknown) {
  if (!dateValue(value)) return "";
  const options: Intl.DateTimeFormatOptions = {
    dateStyle: "medium",
    timeStyle: "short",
  };
  try {
    return new Intl.DateTimeFormat(locale, {
      ...options,
      timeZone: typeof timeZone === "string" ? timeZone : undefined,
    }).format(new Date(value));
  } catch {
    return new Intl.DateTimeFormat(locale, options).format(new Date(value));
  }
}

function schedule(snapshot: Snapshot, locale: Locale) {
  const start = dateTime(snapshot.starts_at, locale, snapshot.time_zone);
  const end = dateTime(snapshot.ends_at, locale, snapshot.time_zone);
  return [start, end].filter(Boolean).join(" – ");
}

function renderDiff({
  locale,
  before,
  after,
}: {
  locale: Locale;
  before?: Snapshot;
  after: Snapshot;
}) {
  const language = locale === "es-MX" ? 0 : 1;
  const display = (value: unknown) => {
    if (typeof value === "boolean") return labels[String(value)][language];
    return typeof value === "string" ? value : "";
  };
  type Change = { label: string; before: string; after: string };
  const changes = fields.flatMap<Change>(([key, es, en]) => {
    const newValue = display(after[key]);
    const oldValue = display(before?.[key]);
    // Old category snapshots may be missing. Only compare recorded values.
    if (
      key === "categories" &&
      (after[key] == null || (before && before[key] == null))
    )
      return [];
    if (before && (before[key] === undefined || after[key] === undefined))
      return [];
    if (oldValue === newValue) return [];
    const format = (value: string) =>
      ["modality", "visibility", "priority"].includes(key) &&
      Object.hasOwn(labels, value)
        ? labels[value][language]
        : value;
    return [
      {
        label: language ? en : es,
        before: format(oldValue),
        after: format(newValue),
      },
    ];
  });
  const scheduled = schedule(after, locale);
  const previous = before ? schedule(before, locale) : "";
  if (
    scheduled !== previous &&
    (!before ||
      (before.starts_at !== undefined && after.starts_at !== undefined))
  )
    changes.unshift({
      label: language ? "Schedule" : "Horario",
      before: previous,
      after: scheduled,
    });
  if (!changes.length) return null;
  return (
    <dl className="av-history-changes">
      {changes.map((change) => (
        <div key={change.label}>
          <dt>{change.label}</dt>
          <dd className={before ? "av-history-comparison" : undefined}>
            {before && (
              <>
                <span>
                  <small>{language ? "Before" : "Antes"}</small>
                  <del>{change.before || "—"}</del>
                </span>
                <span>
                  <small>{language ? "After" : "Después"}</small>
                  {change.after || "—"}
                </span>
              </>
            )}
            {!before && (change.after || "—")}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const withCategories = (revision: Revision) => ({
  ...revision.snapshot,
  categories: revision.categoryNames?.join(", "),
});
const correctionContent = (content: Snapshot) => ({
  ...content,
  meeting_link: content.meetingLink,
  phone_number: content.phoneNumber,
});

export function AppointmentRevisions({
  locale,
  appointmentId,
  civil = false,
  onUnauthorized,
  children,
}: {
  locale: Locale;
  appointmentId: string;
  civil?: boolean;
  onUnauthorized(): void;
  children?: ReactNode;
}) {
  const es = locale === "es-MX";
  const id = useId();
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState(blankHistory);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );

  async function load(more = false) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError(false);
    const turn = generation.current;
    const base =
      "/api/v1/appointments/" +
      (civil ? "civil/" : "") +
      encodeURIComponent(appointmentId);
    const request = (path: string, cursor: number | null) =>
      more && cursor === null
        ? null
        : getWithSession(base + path + (more ? "/page/" + cursor : ""));
    try {
      const [revisions, corrections, completion] = await Promise.all([
        request("/revisions", history.revisions.nextCursor),
        request(
          "/historical-corrections/history",
          history.corrections.nextCursor,
        ),
        civil && !more ? getWithSession(base + "/completion") : null,
      ]);
      if (turn !== generation.current) return;
      const responses = [revisions, corrections, completion];
      if (responses.some((response) => response?.status === 401)) {
        setHistory(blankHistory);
        onUnauthorized();
        return;
      }
      if (responses.some((response) => response && !response.ok)) throw Error();
      const updatedRevisions =
        revisions && revisionPage(await revisions.json(), civil);
      const updatedCorrections =
        corrections && correctionPage(await corrections.json());
      const updatedCompletion = completion
        ? readCompletion(await completion.json())
        : history.completion;
      if (turn !== generation.current) return;
      setHistory({
        revisions: updatedRevisions
          ? {
              ...updatedRevisions,
              items: more
                ? [...history.revisions.items, ...updatedRevisions.items]
                : updatedRevisions.items,
            }
          : history.revisions,
        corrections: updatedCorrections
          ? {
              ...updatedCorrections,
              items: more
                ? [...history.corrections.items, ...updatedCorrections.items]
                : updatedCorrections.items,
            }
          : history.corrections,
        completion: updatedCompletion,
      });
    } catch {
      if (turn === generation.current) {
        setHistory(blankHistory);
        setError(true);
      }
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }

  const rows = [
    ...history.revisions.items.map((item, index) => {
      const previous = history.revisions.items[index + 1];
      return {
        ...item,
        key: "revision-" + item.version,
        title: (Object.hasOwn(operations, item.operation)
          ? operations[item.operation]
          : ["Cita actualizada", "Appointment updated"])[es ? 0 : 1],
        ownerId: item.snapshot.owner_id,
        changes:
          item.operation === "CREATE"
            ? null
            : renderDiff({
                locale,
                before: previous ? withCategories(previous) : undefined,
                after: withCategories(item),
              }),
      };
    }),
    ...history.corrections.items.map((item) => ({
      ...item,
      key: "correction-" + item.revision,
      title: es ? "Datos corregidos" : "Details corrected",
      ownerId: history.revisions.items[0]?.snapshot.owner_id,
      changes: (
        <>
          {renderDiff({
            locale,
            before: correctionContent(item.previousContent),
            after: correctionContent(item.correctedContent),
          })}
          <p>{item.justification}</p>
        </>
      ),
    })),
    ...(history.completion
      ? [
          {
            ...history.completion,
            key: "completion",
            title: es ? "Cita realizada" : "Appointment completed",
            ownerId: history.revisions.items[0]?.snapshot.owner_id,
            changes: null,
          },
        ]
      : []),
  ].sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));

  return (
    <section className="av-appointment-history">
      <div className="appointment-actions av-detail-toolbar">
        {children}
        <button
          type="button"
          className="av-detail-icon-button"
          title={es ? "Historial" : "History"}
          aria-expanded={open}
          aria-controls={id}
          onClick={() => {
            if (!open) {
              setHistory(blankHistory);
              void load();
            }
            setOpen(!open);
          }}
        >
          {appointmentIconLabel("history", es ? "Historial" : "History")}
        </button>
      </div>
      <div id={id} hidden={!open} aria-busy={busy}>
        {busy && (
          <p role="status">
            <LoadingSkeleton shape="list" />
            {es ? "Cargando historial…" : "Loading history…"}
          </p>
        )}
        {error && (
          <>
            <p role="alert">
              {es
                ? "No se pudo cargar el historial."
                : "Could not load history."}
            </p>
            <button type="button" onClick={() => void load()}>
              {es ? "Reintentar" : "Retry"}
            </button>
          </>
        )}
        {!busy && !error && !rows.length && (
          <p>
            {es
              ? "Aún no hay cambios registrados."
              : "No changes recorded yet."}
          </p>
        )}
        {rows.length > 0 && (
          <ol>
            {rows.map((row) => (
              <li key={row.key}>
                <div className="av-history-heading">
                  <strong>{row.title}</strong>
                  <time dateTime={row.occurredAt}>
                    {dateTime(row.occurredAt, locale, undefined)}
                  </time>
                </div>
                <p className="av-history-author">
                  {row.actorId === row.ownerId ? (
                    es ? (
                      "Titular de la agenda"
                    ) : (
                      "Calendar owner"
                    )
                  ) : (
                    <>
                      {es ? "Usuario" : "Account"} <code>{row.actorId}</code>
                    </>
                  )}
                </p>
                {row.changes}
              </li>
            ))}
          </ol>
        )}
        {(history.revisions.nextCursor !== null ||
          history.corrections.nextCursor !== null) && (
          <button type="button" disabled={busy} onClick={() => void load(true)}>
            {es ? "Cargar más" : "Load more"}
          </button>
        )}
      </div>
    </section>
  );
}
