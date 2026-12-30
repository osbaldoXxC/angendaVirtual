import { useEffect, useRef, useState } from "react";
import { CreateCategorySelector } from "./CreateCategorySelector";
import { CustomModalitySelector } from "./CustomModalitySelector";
import { resolveTime, timeZones } from "./AppointmentEditor";
import { AppointmentSchedule, type LocalSchedule } from "./AppointmentSchedule";
import { post } from "./http";
import type { Locale } from "./messages";
export function DelegatedCreate({
  locale,
  ownerId,
  onUnauthorized,
  onCreated,
}: {
  locale: Locale;
  ownerId: string;
  onUnauthorized(): void;
  onCreated(): void;
}) {
  const es = locale === "es-MX";
  const [draft, setDraft] = useState({
    title: "",
    reason: "",
    place: "",
    address: "",
    meetingLink: "",
    phoneNumber: "",
    modality: "IN_PERSON",
    priority: "NORMAL",
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  });
  const [schedule, setSchedule] = useState<LocalSchedule>({
    day: "",
    from: "",
    until: "",
    endDay: "",
  });
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [customModalityId, setCustomModalityId] = useState("");
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<Record<string, unknown> | null>(null);
  const [overlap, setOverlap] = useState<string | null>(null);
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
  async function send(body: Record<string, unknown>, confirmation?: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await post(
        `/api/v1/appointments/${body.type === "DATE_ONLY" ? "delegated-civil" : "delegated"}/${encodeURIComponent(ownerId)}`,
        {
          ...body,
          ...(confirmation ? { overlapConfirmation: confirmation } : {}),
        },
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
        setOverlap(null);
        setMessage(
          es ? "Cita compartida creada." : "Shared appointment created.",
        );
        onCreated();
        return;
      }
      if (response.status === 409) {
        const data = await response.json().catch(() => null);
        if (turn !== generation.current) return;
        if (
          data?.code === "OVERLAP_CONFIRMATION_REQUIRED" &&
          typeof data.confirmationToken === "string"
        ) {
          setOverlap(data.confirmationToken);
          setMessage(
            es
              ? "Hay un cruce. Confirma si deseas continuar."
              : "There is an overlap. Confirm to continue.",
          );
          return;
        }
        setPending(null);
        setOverlap(null);
        setMessage(
          es ? "La solicitud entra en conflicto." : "The request conflicts.",
        );
        return;
      }
      if ([400, 404].includes(response.status)) {
        setPending(null);
        setOverlap(null);
        setMessage(
          es ? "Revisa los datos y el vínculo." : "Check the details and link.",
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
  function submit() {
    if (
      pending ||
      !globalThis.crypto?.randomUUID ||
      !draft.title.trim() ||
      !draft.reason.trim() ||
      !draft.timeZone.trim() ||
      !schedule.day ||
      (draft.modality === "CUSTOM" && !customModalityId)
    ) {
      setMessage(
        es
          ? "Completa los campos requeridos."
          : "Complete the required fields.",
      );
      return;
    }
    const instant = (day: string, time: string) =>
      resolveTime(
        day + "T" + time + (time.length === 5 ? ":00" : ""),
        draft.timeZone,
      );
    const startsAt = schedule.from ? instant(schedule.day, schedule.from) : "";
    const endsAt = schedule.until
      ? instant(schedule.endDay || schedule.day, schedule.until)
      : "";
    if (
      (schedule.from && !startsAt) ||
      (schedule.until && (!schedule.from || !endsAt))
    ) {
      setMessage(
        es
          ? "Esa hora no existe o se repite en la zona elegida. Elige otra hora."
          : "This time is missing or ambiguous in this time zone. Choose another time.",
      );
      return;
    }
    if (endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
      setMessage(
        es
          ? "El fin debe ser posterior al inicio."
          : "The end must be after the start.",
      );
      return;
    }
    const body = {
      requestKey: crypto.randomUUID(),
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
      ...(categoryIds.length ? { categoryIds } : {}),
      ...(startsAt
        ? { timeZone: draft.timeZone, startsAt, ...(endsAt ? { endsAt } : {}) }
        : { type: "DATE_ONLY", startDate: schedule.day }),
    };
    setPending(body);
    void send(body);
  }
  const update = (key: keyof typeof draft, value: string) =>
    setDraft((old) => ({ ...old, [key]: value }));
  return (
    <section>
      <button
        type="button"
        disabled={busy || !!pending}
        onClick={() => setOpen(!open)}
      >
        {es
          ? "Crear cita para este propietario"
          : "Create appointment for this owner"}
      </button>
      {open && (
        <>
          <p>
            {es
              ? "El propietario y todos sus asistentes actuales y futuros podrán ver esta cita."
              : "The owner and all current and future assistants will see this appointment."}
          </p>
          {message && <p role="status">{message}</p>}
          <fieldset disabled={busy || !!pending}>
            {
              <small>
                {locale === "es-MX"
                  ? "Solo necesitas título, motivo y fecha. Deja la hora de inicio vacía para guardar sin hora. El lugar y la dirección son opcionales."
                  : "Only title, reason and date are required. Leave the start time blank for a date-only appointment. Location and address are optional."}
              </small>
            }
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
            <label>
              {es ? "Zona horaria" : "Time zone"}
              <select
                value={draft.timeZone}
                onChange={(e) => update("timeZone", e.target.value)}
              >
                {Array.from(new Set([...timeZones, draft.timeZone])).map(
                  (zone) => (
                    <option key={zone} value={zone}>
                      {zone.replaceAll("_", " ")}
                    </option>
                  ),
                )}
              </select>
            </label>
            <AppointmentSchedule
              locale={locale}
              value={schedule}
              change={setSchedule}
              removeEnd={false}
            />
            <label>
              {es ? "Modalidad" : "Modality"}
              <select
                value={draft.modality}
                onChange={(e) => update("modality", e.target.value)}
              >
                <option value="IN_PERSON">
                  {es ? "Presencial" : "In person"}
                </option>
                <option value="VIRTUAL">Virtual</option>
                <option value="PHONE">{es ? "Telefónica" : "Phone"}</option>
                <option value="CUSTOM">
                  {es ? "Personalizada" : "Custom"}
                </option>
              </select>
            </label>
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
              {es ? "Prioridad" : "Priority"}
              <select
                value={draft.priority}
                onChange={(e) => update("priority", e.target.value)}
              >
                <option value="LOW">{es ? "Baja" : "Low"}</option>
                <option value="NORMAL">Normal</option>
                <option value="HIGH">{es ? "Alta" : "High"}</option>
                <option value="URGENT">{es ? "Urgente" : "Urgent"}</option>
              </select>
            </label>
            <CreateCategorySelector
              locale={locale}
              ownerId={ownerId}
              selected={categoryIds}
              onChange={setCategoryIds}
              disabled={busy || !!pending}
              onUnauthorized={onUnauthorized}
            />
            <button type="button" onClick={submit}>
              {es ? "Crear cita" : "Create appointment"}
            </button>
          </fieldset>
          {pending && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void send(pending, overlap ?? undefined)}
            >
              {overlap
                ? es
                  ? "Confirmar cruce y continuar"
                  : "Confirm overlap and continue"
                : es
                  ? "Reintentar la misma solicitud"
                  : "Retry the same request"}
            </button>
          )}
        </>
      )}
    </section>
  );
}
