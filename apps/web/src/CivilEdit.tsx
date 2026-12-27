import { LoadingSkeleton } from "./LoadingSkeleton";
import { useEffect, useRef, useState } from "react";
import { appointmentIconLabel } from "./AppointmentIcon";
import { CreateCategorySelector } from "./CreateCategorySelector";
import { CustomModalitySelector } from "./CustomModalitySelector";
import { getWithSession, post } from "./http";
import type { Locale } from "./messages";
type Draft = {
  version: number;
  title: string;
  reason: string;
  place: string;
  address: string;
  meetingLink: string;
  phoneNumber: string;
  modality: string;
  customModalityId: string;
  priority: string;
};
export function CivilEdit({
  locale,
  appointmentId,
  onUnauthorized,
  onChanged,
  onPendingChange,
}: {
  locale: Locale;
  appointmentId: string;
  onUnauthorized(): void;
  onChanged(): void;
  onPendingChange?(pending: boolean): void;
}) {
  const es = locale === "es-MX";
  const [draft, setDraft] = useState<Draft | null>(null);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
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
  const base = `/api/v1/appointments/civil/${encodeURIComponent(appointmentId)}`;
  async function load() {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    const turn = generation.current;
    try {
      const response = await getWithSession(base);
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Number.isInteger(data.version) ||
        typeof data.title !== "string" ||
        typeof data.reason !== "string" ||
        typeof data.place !== "string" ||
        !(data.address === null || typeof data.address === "string") ||
        !(data.meetingLink === null || typeof data.meetingLink === "string") ||
        !(data.phoneNumber === null || typeof data.phoneNumber === "string") ||
        !["IN_PERSON", "VIRTUAL", "PHONE", "CUSTOM"].includes(data.modality) ||
        !["LOW", "NORMAL", "HIGH", "URGENT"].includes(data.priority) ||
        !(
          data.customModalityId === null ||
          typeof data.customModalityId === "string"
        ) ||
        !Array.isArray(data.categoryIds) ||
        !data.categoryIds.every((id: unknown) => typeof id === "string")
      )
        throw Error();
      setCategoryIds(data.categoryIds);
      setDraft({
        version: data.version,
        title: data.title,
        reason: data.reason,
        place: data.place,
        address: data.address ?? "",
        meetingLink: data.meetingLink ?? "",
        phoneNumber: data.phoneNumber ?? "",
        modality: data.modality,
        customModalityId: data.customModalityId ?? "",
        priority: data.priority,
      });
    } catch {
      if (turn === generation.current)
        setMessage(
          es ? "No se pudo cargar la cita." : "Could not load the appointment.",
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
      const response = await post(`${base}/edit`, body);
      if (turn !== generation.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.ok) {
        const data = await response.json();
        if (turn !== generation.current) return;
        if (
          !Number.isInteger(data.version) ||
          data.version !== Number(body.baseVersion) + 1
        )
          throw Error();
        setPending(null);
        onPendingChange?.(false);
        setDraft(null);
        setMessage(es ? "Cambio guardado." : "Change saved.");
        onChanged();
        return;
      }
      if ([400, 404, 409, 412].includes(response.status)) {
        setPending(null);
        onPendingChange?.(false);
        setDraft(null);
        setMessage(
          es
            ? "La cita cambió o los datos no son válidos. Vuelve a cargarla."
            : "The appointment changed or the details are invalid. Reload it.",
        );
        return;
      }
      setMessage(
        es
          ? "Resultado no confirmado o edición no disponible. Reintenta la misma solicitud."
          : "Result not confirmed or edit unavailable. Retry the same request.",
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
      !draft ||
      pending ||
      !globalThis.crypto?.randomUUID ||
      !draft.title.trim() ||
      !draft.reason.trim() ||
      !draft.place.trim() ||
      (draft.modality === "CUSTOM" && !draft.customModalityId) ||
      (draft.modality === "IN_PERSON" && !draft.address.trim())
    ) {
      setMessage(es ? "Revisa los datos." : "Check the details.");
      return;
    }
    const body = {
      requestKey: crypto.randomUUID(),
      baseVersion: draft.version,
      title: draft.title,
      reason: draft.reason,
      place: draft.place,
      ...(draft.address.trim() ? { address: draft.address } : {}),
      modality: draft.modality,
      meetingLink:
        draft.modality === "VIRTUAL" ? draft.meetingLink.trim() || null : null,
      phoneNumber:
        draft.modality === "PHONE" ? draft.phoneNumber.trim() || null : null,
      ...(draft.modality === "CUSTOM"
        ? { customModalityId: draft.customModalityId }
        : {}),
      priority: draft.priority,
      categoryIds,
      confirmed: true,
    };
    setPending(body);
    onPendingChange?.(true);
    void send(body);
  }
  const update = (key: keyof Draft, value: string) =>
    setDraft((old) => (old ? { ...old, [key]: value } : old));
  return (
    <section>
      <button
        className="av-civil-action"
        type="button"
        title={es ? "Editar datos" : "Edit details"}
        disabled={busy || !!pending}
        onClick={() => void load()}
      >
        {appointmentIconLabel("edit", es ? "Editar datos" : "Edit details")}
      </button>
      {busy && !pending && <LoadingSkeleton shape="detail" locale={locale} />}
      {message && <p role="status">{message}</p>}
      {draft && (
        <fieldset disabled={busy || !!pending}>
          <p>
            {es
              ? "Disponible solo para fechas futuras inequívocas. No cambia fecha ni visibilidad. Las categorías retiradas se conservan y no pueden modificarse."
              : "Available only for unambiguously future dates. Date and visibility do not change. Retired categories are retained and cannot be changed."}
          </p>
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
                maxLength={4096}
                onChange={(e) => update(key, e.target.value)}
              />
            </label>
          ))}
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
              <option value="CUSTOM">{es ? "Personalizada" : "Custom"}</option>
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
          <p>
            {es
              ? "Al cambiar de modalidad se eliminará el contacto incompatible al guardar."
              : "Changing modality removes the incompatible contact when saved."}
          </p>
          {draft.modality === "CUSTOM" && (
            <CustomModalitySelector
              locale={locale}
              selected={draft.customModalityId}
              onChange={(value) => update("customModalityId", value)}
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
          <p>
            {es ? "Categorías seleccionadas" : "Selected categories"}:{" "}
            {categoryIds.join(", ") || "—"}
          </p>
          <CreateCategorySelector
            locale={locale}
            selected={categoryIds}
            onChange={setCategoryIds}
            disabled={busy || !!pending}
            preserveSelection
            onUnauthorized={onUnauthorized}
          />
          <button type="button" onClick={submit}>
            {es ? "Confirmar cambio" : "Confirm change"}
          </button>
        </fieldset>
      )}
      {pending && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void send(pending)}
        >
          {es ? "Reintentar la misma solicitud" : "Retry the same request"}
        </button>
      )}
    </section>
  );
}
