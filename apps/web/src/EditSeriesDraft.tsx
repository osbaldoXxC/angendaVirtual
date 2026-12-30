import { useEffect, useRef, useState } from "react";
import { post } from "./http";
import type { Locale } from "./messages";
import { CreateCategorySelector } from "./CreateCategorySelector";
import { CustomModalitySelector } from "./CustomModalitySelector";

type Draft = {
  id: string;
  version: number;
  template: {
    title: string;
    reason: string;
    place: string;
    startDate: string;
    type: "DATE_ONLY" | "ALL_DAY";
    endDate?: string;
    busy?: boolean;
    priority: string;
    visibility: string;
    address?: string;
    modality: string;
    customModalityId?: string;
    categoryIds?: string[];
    meetingLink?: string | null;
    phoneNumber?: string | null;
  };
  rule: {
    startDate?: string;
    frequency: string;
    interval: number;
    end: { type: "NEVER" | "UNTIL" | "COUNT"; date?: string; count?: number };
  };
};
type Payload = {
  requestKey: string;
  baseVersion: number;
  template: Draft["template"];
  rule: Draft["rule"];
};
function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1 || month < 1 || month > 12) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return (
    day >= 1 &&
    day <=
      [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  );
}

export function EditSeriesDraft({
  locale,
  draft,
  onUnauthorized,
  onLockChange,
  onUpdated,
}: {
  locale: Locale;
  draft: Draft;
  onUnauthorized(): void;
  onLockChange(value: boolean): void;
  onUpdated(): void;
}) {
  const es = locale === "es-MX",
    live = useRef(true),
    inFlight = useRef(false);
  const [open, setOpen] = useState(false),
    [title, setTitle] = useState(draft.template.title),
    [reason, setReason] = useState(draft.template.reason),
    [place, setPlace] = useState(draft.template.place);
  const [start, setStart] = useState(draft.template.startDate),
    [endDate, setEndDate] = useState(draft.template.endDate ?? ""),
    [busyDay, setBusyDay] = useState(draft.template.busy ?? true);
  const [address, setAddress] = useState(draft.template.address ?? ""),
    [meetingLink, setMeetingLink] = useState(draft.template.meetingLink ?? ""),
    [phone, setPhone] = useState(draft.template.phoneNumber ?? "");
  const [type, setType] = useState(draft.template.type),
    [modality, setModality] = useState(draft.template.modality),
    [customId, setCustomId] = useState(draft.template.customModalityId ?? "");
  const [categories, setCategories] = useState(
    (draft.template.categoryIds ?? []).map((id) => id.toLowerCase()),
  );
  const [priority, setPriority] = useState(draft.template.priority),
    [visibility, setVisibility] = useState(draft.template.visibility);
  const [frequency, setFrequency] = useState(draft.rule.frequency),
    [interval, setInterval] = useState(String(draft.rule.interval));
  const [endType, setEndType] = useState(draft.rule.end.type),
    [until, setUntil] = useState(draft.rule.end.date ?? ""),
    [count, setCount] = useState(String(draft.rule.end.count ?? ""));
  const [pending, setPending] = useState<Payload | null>(null),
    [sent, setSent] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  function prepare() {
    const n = Number(interval),
      occurrences = Number(count),
      clean = [title.trim(), reason.trim(), place.trim()],
      location = address.trim(),
      link = meetingLink.trim(),
      number = phone.trim();
    if (
      !clean.every((value) => value.length > 0 && value.length <= 4096) ||
      !/^\d+$/.test(interval) ||
      !Number.isInteger(n) ||
      n < 1 ||
      n > 10000 ||
      !validDate(start) ||
      (type === "ALL_DAY" && (!validDate(endDate) || endDate <= start)) ||
      (endType === "UNTIL" && (!validDate(until) || until < start)) ||
      (endType === "COUNT" &&
        (!/^\d+$/.test(count) ||
          !Number.isSafeInteger(occurrences) ||
          occurrences < 1 ||
          occurrences > 2147483647)) ||
      [location, link, number].some((value) => value.length > 4096) ||
      (modality === "IN_PERSON" && !location) ||
      (modality === "CUSTOM" &&
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          customId,
        )) ||
      categories.length > 10 ||
      new Set(categories).size !== categories.length ||
      !globalThis.crypto?.randomUUID
    ) {
      setMessage(
        es
          ? "Revisa los campos, las fechas y el intervalo."
          : "Check the fields, dates and interval.",
      );
      return;
    }
    const template: Draft["template"] = {
      ...draft.template,
      title: clean[0],
      reason: clean[1],
      place: clean[2],
      startDate: start,
      priority,
      visibility,
      type,
      modality,
      categoryIds: categories,
    };
    if (location) template.address = location;
    else delete template.address;
    if (modality === "CUSTOM")
      template.customModalityId = customId.toLowerCase();
    else delete template.customModalityId;
    if (modality === "VIRTUAL") template.meetingLink = link || null;
    else delete template.meetingLink;
    if (modality === "PHONE") template.phoneNumber = number || null;
    else delete template.phoneNumber;
    if (type === "ALL_DAY") {
      template.endDate = endDate;
      template.busy = busyDay;
    } else {
      delete template.endDate;
      delete template.busy;
    }
    const end =
      endType === "UNTIL"
        ? { type: "UNTIL" as const, date: until }
        : endType === "COUNT"
          ? { type: "COUNT" as const, count: occurrences }
          : { type: "NEVER" as const };
    setMessage("");
    setPending({
      requestKey: globalThis.crypto.randomUUID(),
      baseVersion: draft.version,
      template,
      rule: { ...draft.rule, startDate: start, frequency, interval: n, end },
    });
    onLockChange(true);
  }
  async function save() {
    if (!pending || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setSent(true);
    setMessage("");
    try {
      const response = await post(
        `/api/v1/civil-series-drafts/${encodeURIComponent(draft.id)}/edit`,
        pending,
      );
      if (!live.current) return;
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.ok) {
        const data = await response.json();
        if (!live.current) return;
        if (data?.state !== "DRAFT" || data.version !== pending.baseVersion + 1)
          throw Error();
        onLockChange(false);
        onUpdated();
        return;
      }
      if ([400, 404, 409].includes(response.status)) {
        setPending(null);
        setSent(false);
        onLockChange(false);
        setOpen(false);
        setMessage(
          es
            ? "El borrador cambió o la solicitud no es válida. Vuelve a cargarlo."
            : "The draft changed or the request is invalid. Reload it.",
        );
        return;
      }
      throw Error();
    } catch {
      if (live.current)
        setMessage(
          es
            ? "Resultado no confirmado. Reintenta la misma solicitud."
            : "Result unconfirmed. Retry the same request.",
        );
    } finally {
      inFlight.current = false;
      if (live.current) setBusy(false);
    }
  }
  return (
    <section>
      <h4>{es ? "Editar borrador" : "Edit draft"}</h4>
      {message && <p role="status">{message}</p>}
      {!open && (
        <button
          type="button"
          onClick={() => {
            setMessage("");
            setOpen(true);
          }}
        >
          {es ? "Editar borrador" : "Edit draft"}
        </button>
      )}
      {open && (
        <>
          <p>
            {es
              ? "Los cambios no activan la serie."
              : "Changes do not activate the series."}
          </p>
          <fieldset disabled={!!pending}>
            <legend>
              {es ? "Datos y recurrencia" : "Details and recurrence"}
            </legend>
            <label>
              {es ? "Título" : "Title"}
              <input
                value={title}
                maxLength={4096}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label>
              {es ? "Motivo" : "Reason"}
              <input
                value={reason}
                maxLength={4096}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            <label>
              {es ? "Lugar" : "Place"}
              <input
                value={place}
                maxLength={4096}
                onChange={(e) => setPlace(e.target.value)}
              />
            </label>
            <label>
              {es ? "Dirección" : "Address"}
              <input
                value={address}
                maxLength={4096}
                onChange={(e) => setAddress(e.target.value)}
              />
            </label>
            <label>
              {es ? "Modalidad" : "Modality"}
              <select
                value={modality}
                onChange={(e) => setModality(e.target.value)}
              >
                <option value="IN_PERSON">
                  {es ? "Presencial" : "In person"}
                </option>
                <option value="VIRTUAL">Virtual</option>
                <option value="PHONE">{es ? "Teléfono" : "Phone"}</option>
                <option value="CUSTOM">
                  {es ? "Personalizada" : "Custom"}
                </option>
              </select>
            </label>
            {modality === "CUSTOM" && (
              <CustomModalitySelector
                locale={locale}
                selected={customId}
                onChange={setCustomId}
                disabled={!!pending}
                onUnauthorized={onUnauthorized}
              />
            )}
            {modality === "VIRTUAL" && (
              <label>
                {es ? "Enlace de reunión" : "Meeting link"}
                <input
                  value={meetingLink}
                  maxLength={4096}
                  onChange={(e) => setMeetingLink(e.target.value)}
                />
              </label>
            )}
            {modality === "PHONE" && (
              <label>
                {es ? "Teléfono" : "Phone number"}
                <input
                  value={phone}
                  maxLength={4096}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </label>
            )}
            <label>
              {es ? "Prioridad" : "Priority"}
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
              >
                {[
                  ["LOW", es ? "Baja" : "Low"],
                  ["NORMAL", "Normal"],
                  ["HIGH", es ? "Alta" : "High"],
                  ["URGENT", es ? "Urgente" : "Urgent"],
                ].map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {es ? "Visibilidad" : "Visibility"}
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value)}
              >
                <option value="PRIVATE">{es ? "Privada" : "Private"}</option>
                <option value="SHARED">{es ? "Compartida" : "Shared"}</option>
              </select>
            </label>
            <label>
              {es ? "Fecha inicial" : "Start date"}
              <input
                type="date"
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
            </label>
            <label>
              {es ? "Tipo" : "Type"}
              <select
                value={type}
                onChange={(e) => setType(e.target.value as typeof type)}
              >
                <option value="DATE_ONLY">
                  {es ? "Solo fecha" : "Date only"}
                </option>
                <option value="ALL_DAY">
                  {es ? "Todo el día" : "All day"}
                </option>
              </select>
            </label>
            {type === "ALL_DAY" && (
              <>
                <label>
                  {es ? "Fecha final exclusiva" : "Exclusive end date"}
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={busyDay}
                    onChange={(e) => setBusyDay(e.target.checked)}
                  />
                  {es ? "Ocupado" : "Busy"}
                </label>
              </>
            )}
            <CreateCategorySelector
              locale={locale}
              selected={categories}
              onChange={setCategories}
              disabled={!!pending}
              preserveSelection
              onUnauthorized={onUnauthorized}
            />
            {categories.length > 0 && (
              <div>
                <p>{es ? "Categorías seleccionadas" : "Selected categories"}</p>
                {categories.map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() =>
                      setCategories((old) =>
                        old.filter((value) => value !== id),
                      )
                    }
                  >
                    {es ? "Quitar" : "Remove"} {id}
                  </button>
                ))}
              </div>
            )}
            <label>
              {es ? "Frecuencia" : "Frequency"}
              <select
                value={frequency}
                onChange={(e) => setFrequency(e.target.value)}
              >
                {[
                  ["DAILY", es ? "Diaria" : "Daily"],
                  ["WEEKLY", es ? "Semanal" : "Weekly"],
                  ["MONTHLY", es ? "Mensual" : "Monthly"],
                  ["YEARLY", es ? "Anual" : "Yearly"],
                ].map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {es ? "Intervalo" : "Interval"}
              <input
                inputMode="numeric"
                value={interval}
                onChange={(e) => setInterval(e.target.value)}
              />
            </label>
            <label>
              {es ? "Final" : "End"}
              <select
                value={endType}
                onChange={(e) => setEndType(e.target.value as typeof endType)}
              >
                <option value="NEVER">
                  {es ? "Sin fecha final" : "No end date"}
                </option>
                <option value="UNTIL">
                  {es ? "Hasta una fecha" : "Until a date"}
                </option>
                <option value="COUNT">
                  {es ? "Número de ocurrencias" : "Number of occurrences"}
                </option>
              </select>
            </label>
            {endType === "UNTIL" && (
              <label>
                {es ? "Hasta" : "Until"}
                <input
                  type="date"
                  value={until}
                  onChange={(e) => setUntil(e.target.value)}
                />
              </label>
            )}
            {endType === "COUNT" && (
              <label>
                {es ? "Ocurrencias" : "Occurrences"}
                <input
                  inputMode="numeric"
                  value={count}
                  onChange={(e) => setCount(e.target.value)}
                />
              </label>
            )}
          </fieldset>
          {!pending ? (
            <>
              <button type="button" onClick={prepare}>
                {es ? "Revisar cambios" : "Review changes"}
              </button>
              <button type="button" onClick={() => setOpen(false)}>
                {es ? "Cancelar" : "Cancel"}
              </button>
            </>
          ) : (
            <>
              <p>
                {es
                  ? "Confirma los cambios al borrador inactivo."
                  : "Confirm changes to the inactive draft."}
              </p>
              <p>
                {pending.template.title} · {pending.template.reason} ·{" "}
                {pending.template.place}
              </p>
              <p>
                {es ? "Fecha y tipo" : "Date and type"}:{" "}
                {pending.template.startDate} · {pending.template.type}
                {pending.template.endDate
                  ? " – " + pending.template.endDate
                  : ""}
                {pending.template.type === "ALL_DAY"
                  ? pending.template.busy
                    ? es
                      ? " · ocupado"
                      : " · busy"
                    : es
                      ? " · libre"
                      : " · free"
                  : ""}
              </p>
              <p>
                {es ? "Modalidad" : "Modality"}: {pending.template.modality}
                {pending.template.customModalityId
                  ? " · " + pending.template.customModalityId
                  : ""}
                {pending.template.address
                  ? " · " + pending.template.address
                  : ""}
                {pending.template.meetingLink
                  ? " · " + pending.template.meetingLink
                  : ""}
                {pending.template.phoneNumber
                  ? " · " + pending.template.phoneNumber
                  : ""}
              </p>
              <p>
                {es ? "Prioridad y visibilidad" : "Priority and visibility"}:{" "}
                {pending.template.priority} · {pending.template.visibility}
              </p>
              <p>
                {es ? "Categorías" : "Categories"}:{" "}
                {pending.template.categoryIds?.join(", ") || "—"}
              </p>
              <p>
                {es ? "Recurrencia" : "Recurrence"}: {pending.rule.frequency} /{" "}
                {pending.rule.interval} · {pending.rule.end.type}
                {pending.rule.end.date ? " · " + pending.rule.end.date : ""}
                {pending.rule.end.count ? " · " + pending.rule.end.count : ""}
              </p>
              <button type="button" disabled={busy} onClick={() => void save()}>
                {sent
                  ? es
                    ? "Reintentar"
                    : "Retry"
                  : es
                    ? "Guardar cambios"
                    : "Save changes"}
              </button>
              {!sent && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setPending(null);
                    onLockChange(false);
                  }}
                >
                  {es ? "Volver" : "Back"}
                </button>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
