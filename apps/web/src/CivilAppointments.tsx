import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { getWithSession, post } from "./http";
import type { Locale } from "./messages";
import { RecurrencePreview } from "./RecurrencePreview";
import { SavedSeriesDrafts } from "./SavedSeriesDrafts";
import { CreateCategorySelector } from "./CreateCategorySelector";
import { CustomModalitySelector } from "./CustomModalitySelector";
import { CivilEdit } from "./CivilEdit";
import { AppointmentRevisions } from "./AppointmentRevisions";
import { CivilDeletion } from "./CivilDeletion";
import { CivilCancellation } from "./CivilCancellation";
import { CivilCompletion } from "./CivilCompletion";
import { CivilDates } from "./CivilDates";
import { SharedCivilDetail } from "./SharedCivilDetail";
import { CivilVisibility } from "./CivilVisibility";
import { HistoricalCorrection } from "./HistoricalCorrection";
import { CivilDeleted } from "./CivilDeleted";

type Civil = {
  id: string;
  title: string;
  reason: string;
  place: string;
  type: "DATE_ONLY" | "ALL_DAY";
  startDate: string;
  endDate?: string;
  busy?: boolean;
  customModalityName?: string | null;
  categoryNames?: string[];
  version: number;
  visibility?: string;
  viewerLinks?: Record<string, number>;
  cancelledAt?: string | null;
  completedAt?: string | null;
};
export type CivilPreset = {
  endDate: string;
  busy: boolean;
  repeat: boolean;
  categoryIds: string[];
  modality: string;
  meetingLink: string;
  phoneNumber: string;
  customModalityId: string;
  type: "ALL_DAY" | "DATE_ONLY";
  startDate: string;
  title: string;
  reason: string;
  place: string;
  address: string;
  priority: string;
  visibility: string;
};
export function CivilAppointments({
  preset,
  onReturn,
  locale,
  calendarId,
  ownerId,
  onUnauthorized,
}: {
  locale: Locale;
  calendarId: string;
  preset?: CivilPreset;
  onReturn?: (saved: boolean, changes: CivilPreset) => void;
  ownerId?: string;
  onUnauthorized(): void;
}) {
  const es = locale === "es-MX";
  const [created, setCreated] = useState(false);
  const [draft, setDraft] = useState({
    title: "",
    reason: "",
    place: "",
    address: "",
    meetingLink: "",
    phoneNumber: "",
    modality: "IN_PERSON",
    priority: "NORMAL",
    visibility: "PRIVATE",
    type: "DATE_ONLY",
    startDate: "",
    endDate: "",
    busy: true,
    ...preset,
  });
  const [categoryIds, setCategoryIds] = useState<string[]>(
    preset?.categoryIds ?? [],
  );
  const [customModalityId, setCustomModalityId] = useState(
    preset?.customModalityId ?? "",
  );
  const [range, setRange] = useState({ start: "", end: "" });
  const [active, setActive] = useState<typeof range | null>(null);
  const [items, setItems] = useState<Civil[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [pending, setPending] = useState<Record<string, unknown> | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const flight = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  const update = (key: string, value: string | boolean) =>
    setDraft((old) => ({ ...old, [key]: value }));
  async function load(r: typeof range, next?: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await getWithSession(
        ownerId
          ? `/api/v1/shared-agendas/${encodeURIComponent(ownerId)}/civil/${encodeURIComponent(r.start)}/${encodeURIComponent(r.end)}${next ? `/${encodeURIComponent(next)}` : ""}`
          : `/api/v1/appointments/civil/range/${encodeURIComponent(r.start)}/${encodeURIComponent(r.end)}${next ? `/${encodeURIComponent(next)}` : ""}`,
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
        !(data.nextCursor === null || typeof data.nextCursor === "string")
      )
        throw Error();
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
      setActive(r);
      setLoaded(true);
    } catch {
      if (turn === generation.current)
        setMessage(
          es ? "No se pudo cargar la lista." : "Could not load the list.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  async function send(body: Record<string, unknown>) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await post(
        ownerId
          ? `/api/v1/appointments/delegated-civil/${encodeURIComponent(ownerId)}`
          : "/api/v1/appointments/civil",
        body,
      );
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 200 || response.status === 201) {
        const data = await response.json();
        if (turn !== generation.current) return;
        if (typeof data.id !== "string") throw Error();
        setPending(null);
        if (preset) setCreated(true);
        setMessage((es ? "Cita creada: " : "Appointment created: ") + data.id);
        setLoaded(false);
        setItems([]);
        setCursor(null);
        return;
      }
      if ([400, 404, 409].includes(response.status)) {
        setPending(null);
        setMessage(
          es
            ? "Revisa los datos o la agenda; la solicitud no pudo aplicarse."
            : "Check the details or calendar; the request could not be applied.",
        );
        return;
      }
      setMessage(
        es
          ? "Resultado no confirmado. Reintenta la misma solicitud."
          : "Result not confirmed. Retry the same request.",
      );
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "Resultado no confirmado. Reintenta la misma solicitud."
            : "Result not confirmed. Retry the same request.",
        );
    } finally {
      flight.current = false;
      if (turn === generation.current) setBusy(false);
    }
  }
  function create() {
    if (flight.current || pending) return;
    if (
      !globalThis.crypto?.randomUUID ||
      (!ownerId && !calendarId.trim()) ||
      !draft.title.trim() ||
      !draft.reason.trim() ||
      !draft.place.trim() ||
      !draft.startDate ||
      (draft.modality === "CUSTOM" && !customModalityId) ||
      (draft.modality === "IN_PERSON" && !draft.address.trim()) ||
      (draft.type === "ALL_DAY" &&
        (!draft.endDate || draft.endDate <= draft.startDate))
    ) {
      setMessage(
        es
          ? "Revisa los campos y las fechas; se requiere una clave segura."
          : "Check the fields and dates; a secure key is required.",
      );
      return;
    }
    const body = {
      requestKey: globalThis.crypto.randomUUID(),
      ...(ownerId ? {} : { calendarId }),
      title: draft.title,
      reason: draft.reason,
      place: draft.place,
      ...(draft.address.trim() ? { address: draft.address } : {}),
      modality: draft.modality,
      meetingLink:
        draft.modality === "VIRTUAL" ? draft.meetingLink.trim() || null : null,
      phoneNumber:
        draft.modality === "PHONE" ? draft.phoneNumber.trim() || null : null,
      ...(draft.modality === "CUSTOM" ? { customModalityId } : {}),
      priority: draft.priority,
      ...(ownerId ? {} : { visibility: draft.visibility }),
      type: draft.type,
      startDate: draft.startDate,
      ...(categoryIds.length ? { categoryIds } : {}),
      ...(draft.type === "ALL_DAY"
        ? { endDate: draft.endDate, busy: draft.busy }
        : {}),
    };
    setPending(body);
    void send(body);
  }
  return (
    <section>
      {onReturn && preset && (
        <div
          className="av-kinds"
          role="group"
          aria-label={es ? "Tipo de cita" : "Appointment type"}
        >
          <button
            type="button"
            className="av-civil-return"
            disabled={busy || !!pending}
            onClick={() =>
              onReturn(created, {
                ...preset,
                ...draft,
                type: draft.type === "ALL_DAY" ? "ALL_DAY" : "DATE_ONLY",
                categoryIds,
                customModalityId,
              })
            }
          >
            {created
              ? es
                ? "Volver a la agenda"
                : "Return to calendar"
              : es
                ? "Con hora"
                : "Timed"}
          </button>
          {!created &&
            (["DATE_ONLY", "ALL_DAY"] as const).map((type) => (
              <button
                key={type}
                type="button"
                disabled={busy || !!pending}
                aria-pressed={draft.type === type}
                onClick={() => update("type", type)}
              >
                {type === "DATE_ONLY"
                  ? es
                    ? "Solo fecha"
                    : "Date only"
                  : es
                    ? "Todo el día"
                    : "All day"}
              </button>
            ))}
        </div>
      )}
      {!ownerId && (!preset || preset.repeat) && (
        <RecurrencePreview
          locale={locale}
          onUnauthorized={onUnauthorized}
          template={{
            calendarId,
            title: draft.title,
            reason: draft.reason,
            place: draft.place,
            ...(draft.address.trim() ? { address: draft.address } : {}),
            modality: draft.modality,
            meetingLink:
              draft.modality === "VIRTUAL"
                ? draft.meetingLink.trim() || null
                : null,
            phoneNumber:
              draft.modality === "PHONE"
                ? draft.phoneNumber.trim() || null
                : null,
            ...(draft.modality === "CUSTOM" ? { customModalityId } : {}),
            priority: draft.priority,
            visibility: draft.visibility,
            type: draft.type,
            startDate: draft.startDate,
            ...(categoryIds.length ? { categoryIds } : {}),
            ...(draft.type === "ALL_DAY"
              ? { endDate: draft.endDate, busy: draft.busy }
              : {}),
          }}
        />
      )}
      {!ownerId && !preset && (
        <SavedSeriesDrafts locale={locale} onUnauthorized={onUnauthorized} />
      )}
      {!preset && (
        <h2>
          {ownerId
            ? es
              ? "Citas compartidas sin hora"
              : "Shared appointments without a time"
            : es
              ? "Citas sin hora"
              : "Appointments without a time"}
        </h2>
      )}
      {busy && !pending && <LoadingSkeleton shape="list" locale={locale} />}
      {message && <p role="status">{message}</p>}
      <fieldset disabled={busy || !!pending || created}>
        {(
          [
            ["title", es ? "Título" : "Title"],
            ["reason", es ? "Motivo" : "Reason"],
            ["place", es ? "Lugar" : "Place"],
            ["address", es ? "Dirección" : "Address"],
          ] as const
        ).map(([key, label]) => (
          <label key={key}>
            {label}
            <input
              value={draft[key]}
              onChange={(e) => update(key, e.target.value)}
            />
          </label>
        ))}
        {(
          [
            [
              "modality",
              es ? "Modalidad" : "Modality",
              [
                ["IN_PERSON", es ? "Presencial" : "In person"],
                ["VIRTUAL", "Virtual"],
                ["PHONE", es ? "Telefónica" : "Phone"],
                ["CUSTOM", es ? "Personalizada" : "Custom"],
              ],
            ],
            [
              "priority",
              es ? "Prioridad" : "Priority",
              [
                ["LOW", es ? "Baja" : "Low"],
                ["NORMAL", "Normal"],
                ["HIGH", es ? "Alta" : "High"],
                ["URGENT", es ? "Urgente" : "Urgent"],
              ],
            ],
            [
              "visibility",
              es ? "Visibilidad" : "Visibility",
              [
                ["PRIVATE", es ? "Privada" : "Private"],
                ["SHARED", es ? "Compartida" : "Shared"],
              ],
            ],
            [
              "type",
              es ? "Tipo" : "Type",
              [
                ["DATE_ONLY", es ? "Solo fecha" : "Date only"],
                ["ALL_DAY", es ? "Todo el día" : "All day"],
              ],
            ],
          ] as [
            "modality" | "priority" | "visibility" | "type",
            string,
            string[][],
          ][]
        )
          .filter(
            ([key]) =>
              (!ownerId || key !== "visibility") && (!preset || key !== "type"),
          )
          .map(([key, label, choices]) => (
            <label key={key}>
              {label}
              <select
                value={draft[key]}
                onChange={(e) => update(key, e.target.value)}
              >
                {choices.map(([value, text]) => (
                  <option key={value} value={value}>
                    {text}
                  </option>
                ))}
              </select>
            </label>
          ))}
        {draft.modality === "VIRTUAL" && (
          <label>
            {locale === "es-MX"
              ? "Enlace de reunión (opcional)"
              : "Meeting link (optional)"}
            <input
              maxLength={4096}
              value={draft.meetingLink}
              onChange={(e) => update("meetingLink", e.target.value)}
            />
          </label>
        )}
        {draft.modality === "PHONE" && (
          <label>
            {locale === "es-MX"
              ? "Teléfono (opcional)"
              : "Phone number (optional)"}
            <input
              maxLength={4096}
              value={draft.phoneNumber}
              onChange={(e) => update("phoneNumber", e.target.value)}
            />
          </label>
        )}
        {draft.modality === "CUSTOM" && (
          <CustomModalitySelector
            locale={locale}
            ownerId={ownerId}
            selected={customModalityId}
            onChange={setCustomModalityId}
            disabled={busy || !!pending}
            onUnauthorized={onUnauthorized}
          />
        )}
        <label>
          {es ? "Fecha inicial" : "Start date"}
          <input
            type="date"
            value={draft.startDate}
            onChange={(e) => update("startDate", e.target.value)}
          />
        </label>
        {draft.type === "ALL_DAY" && (
          <>
            <label>
              {es ? "Fecha final exclusiva" : "Exclusive end date"}
              <small>
                {es
                  ? "La cita termina al comenzar este día."
                  : "The appointment ends at the start of this day."}
              </small>
              <input
                type="date"
                value={draft.endDate}
                onChange={(e) => update("endDate", e.target.value)}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={draft.busy}
                onChange={(e) => update("busy", e.target.checked)}
              />
              {es ? "Ocupado" : "Busy"}
            </label>
          </>
        )}
        <CreateCategorySelector
          compact={!ownerId}
          locale={locale}
          ownerId={ownerId}
          selected={categoryIds}
          onChange={setCategoryIds}
          disabled={busy || !!pending}
          onUnauthorized={onUnauthorized}
        />
        <button type="button" onClick={create}>
          {es ? "Crear cita" : "Create appointment"}
        </button>
      </fieldset>
      {pending && (
        <button disabled={busy} onClick={() => void send(pending)}>
          {es ? "Reintentar la misma solicitud" : "Retry the same request"}
        </button>
      )}
      {!preset && (
        <>
          <fieldset disabled={busy || !!pending}>
            <label>
              {es ? "Inicio del rango" : "Range start"}
              <input
                type="date"
                value={range.start}
                onChange={(e) => setRange({ ...range, start: e.target.value })}
              />
            </label>
            <label>
              {es ? "Fin exclusivo del rango" : "Exclusive range end"}
              <input
                type="date"
                value={range.end}
                onChange={(e) => setRange({ ...range, end: e.target.value })}
              />
            </label>
            <button
              type="button"
              onClick={() => {
                if (!range.start || !range.end || range.start >= range.end) {
                  setMessage(es ? "Revisa el rango." : "Check the range.");
                  return;
                }
                void load(range);
              }}
            >
              {es ? "Consultar" : "Load"}
            </button>
          </fieldset>
          {loaded && !items.length && (
            <p>
              {es
                ? "No hay citas en el rango."
                : "No appointments in this range."}
            </p>
          )}
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                {item.title}
                {item.cancelledAt
                  ? es
                    ? " (Cancelada)"
                    : " (Cancelled)"
                  : item.completedAt
                    ? es
                      ? " (Realizada)"
                      : " (Completed)"
                    : ""}{" "}
                ·{" "}
                {item.type === "ALL_DAY"
                  ? es
                    ? "Todo el día"
                    : "All day"
                  : es
                    ? "Solo fecha"
                    : "Date only"}{" "}
                · {item.startDate}
                {item.endDate
                  ? ` – ${item.endDate} (${es ? "fin exclusivo" : "exclusive end"})`
                  : ""}{" "}
                · {item.reason} · {item.place}
                {item.customModalityName ? ` · ${item.customModalityName}` : ""}
                {item.categoryNames?.length
                  ? ` · ${item.categoryNames.join(", ")}`
                  : ""}{" "}
                · {item.id}
                {ownerId && (
                  <SharedCivilDetail
                    locale={locale}
                    ownerId={ownerId}
                    appointmentId={item.id}
                    onUnauthorized={onUnauthorized}
                    onScopeLost={() => {
                      generation.current++;
                      flight.current = false;
                      setBusy(false);
                      setItems([]);
                      setCursor(null);
                      setLoaded(false);
                      setMessage(
                        es
                          ? "La cita o el acceso ya no están disponibles."
                          : "The appointment or access is no longer available.",
                      );
                    }}
                  />
                )}
                {!ownerId && (
                  <>
                    {!item.cancelledAt && !item.completedAt && (
                      <>
                        <CivilEdit
                          locale={locale}
                          appointmentId={item.id}
                          onUnauthorized={onUnauthorized}
                          onChanged={() => {
                            if (active) void load(active);
                          }}
                        />
                        <CivilDates
                          locale={locale}
                          appointment={item}
                          onUnauthorized={onUnauthorized}
                          onChanged={() => {
                            if (active) void load(active);
                          }}
                        />
                      </>
                    )}
                    {!item.cancelledAt && (
                      <HistoricalCorrection
                        civil
                        locale={locale}
                        appointment={item}
                        onUnauthorized={onUnauthorized}
                        onChanged={() => {
                          if (active) void load(active);
                        }}
                      />
                    )}
                    <AppointmentRevisions
                      civil
                      locale={locale}
                      appointmentId={item.id}
                      onUnauthorized={onUnauthorized}
                    />
                    {!item.cancelledAt && !item.completedAt && (
                      <CivilCancellation
                        locale={locale}
                        id={item.id}
                        version={item.version}
                        operation="cancel"
                        onUnauthorized={onUnauthorized}
                        onChanged={() => {
                          if (active) void load(active);
                        }}
                      />
                    )}
                    {!item.cancelledAt && !item.completedAt && (
                      <CivilCompletion
                        locale={locale}
                        id={item.id}
                        version={item.version}
                        operation="complete"
                        onUnauthorized={onUnauthorized}
                        onChanged={() => {
                          if (active) void load(active);
                        }}
                      />
                    )}
                    {!item.cancelledAt &&
                      !item.completedAt &&
                      (item.visibility === "PRIVATE" ||
                        item.visibility === "SHARED") && (
                        <CivilVisibility
                          title={item.title}
                          viewerLinks={item.viewerLinks}
                          locale={locale}
                          id={item.id}
                          version={item.version}
                          operation={
                            item.visibility === "PRIVATE"
                              ? "share"
                              : "privatize"
                          }
                          onUnauthorized={onUnauthorized}
                          onChanged={() => {
                            if (active) void load(active);
                          }}
                        />
                      )}
                    {!item.cancelledAt &&
                      !item.completedAt &&
                      (item.visibility === "PRIVATE" ||
                        item.visibility === "SHARED") && (
                        <CivilDeletion
                          locale={locale}
                          id={item.id}
                          version={item.version}
                          operation="delete"
                          onUnauthorized={onUnauthorized}
                          onChanged={() => {
                            if (active) void load(active);
                          }}
                        />
                      )}
                  </>
                )}
              </li>
            ))}
          </ul>
          {cursor && active && (
            <button
              disabled={busy || !!pending}
              onClick={() => void load(active, cursor)}
            >
              {es ? "Cargar más" : "Load more"}
            </button>
          )}
          {!ownerId && (
            <CivilDeleted
              locale={locale}
              onUnauthorized={onUnauthorized}
              onChanged={() => {
                if (active) void load(active);
              }}
            />
          )}
        </>
      )}
    </section>
  );
}
