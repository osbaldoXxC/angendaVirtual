import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { CreateCategorySelector } from "./CreateCategorySelector";
import { CustomModalitySelector } from "./CustomModalitySelector";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";

type End = { type: "NEVER" | "UNTIL" | "COUNT"; date?: string; count?: number };
type Draft = {
  id: string;
  version: number;
  template: {
    title: string;
    reason: string;
    place: string;
    address?: string;
    modality: string;
    customModalityId?: string;
    categoryIds?: string[];
    meetingLink?: string | null;
    phoneNumber?: string | null;
    startDate: string;
    type: "DATE_ONLY" | "ALL_DAY";
    endDate?: string;
    busy?: boolean;
    priority: string;
    visibility: string;
  };
  rule: { frequency: string; interval: number; end: End };
};
type Payload = {
  requestKey: string;
  baseVersion: number;
  template: Draft["template"];
  rule: Draft["rule"];
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4)),
    month = Number(value.slice(5, 7)),
    day = Number(value.slice(8, 10));
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return (
    year >= 1 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <=
      [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  );
}

export function EditSeriesDraft({
  locale,
  draft,
  session,
  onUnauthorized,
  onLockChange,
  onUpdated,
}: {
  locale: Locale;
  draft: Draft;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
  onLockChange(value: boolean): void;
  onUpdated(): void;
}) {
  const { themed, palette } = useNativeTheme();
  const es = locale === "es-MX",
    live = useRef(true),
    inFlight = useRef(false);
  const [open, setOpen] = useState(false),
    [title, setTitle] = useState(draft.template.title),
    [reason, setReason] = useState(draft.template.reason),
    [place, setPlace] = useState(draft.template.place),
    [interval, setInterval] = useState(String(draft.rule.interval));
  const [address, setAddress] = useState(draft.template.address ?? ""),
    [meetingLink, setMeetingLink] = useState(draft.template.meetingLink ?? ""),
    [phoneNumber, setPhoneNumber] = useState(draft.template.phoneNumber ?? "");
  const [modality, setModality] = useState(draft.template.modality),
    [customModalityId, setCustomModalityId] = useState(
      draft.template.customModalityId ?? "",
    );
  const [categoryIds, setCategoryIds] = useState(
    (draft.template.categoryIds ?? []).map((id) => id.toLowerCase()),
  );
  const [temporalType, setTemporalType] = useState<"DATE_ONLY" | "ALL_DAY">(
    draft.template.type,
  );
  const [startDate, setStartDate] = useState(draft.template.startDate),
    [endDate, setEndDate] = useState(draft.template.endDate ?? ""),
    [busyDay, setBusyDay] = useState(draft.template.busy ?? true);
  const [priority, setPriority] = useState(draft.template.priority),
    [visibility, setVisibility] = useState(draft.template.visibility),
    [frequency, setFrequency] = useState(draft.rule.frequency);
  const [endType, setEndType] = useState<End["type"]>(draft.rule.end.type),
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
      amount = Number(count),
      clean = [title.trim(), reason.trim(), place.trim()];
    if (
      !clean.every((value) => value.length > 0 && value.length <= 4096) ||
      !/^\d+$/.test(interval) ||
      !Number.isInteger(n) ||
      n < 1 ||
      n > 10000 ||
      !validDate(startDate) ||
      [address.trim(), meetingLink.trim(), phoneNumber.trim()].some(
        (value) => value.length > 4096,
      ) ||
      (modality === "IN_PERSON" && !address.trim()) ||
      (modality === "CUSTOM" && !uuid.test(customModalityId)) ||
      categoryIds.length > 10 ||
      categoryIds.some((id) => !uuid.test(id)) ||
      new Set(categoryIds.map((id) => id.toLowerCase())).size !==
        categoryIds.length ||
      (temporalType === "ALL_DAY" &&
        (!validDate(endDate) || endDate <= startDate)) ||
      (endType === "UNTIL" && (!validDate(until) || until < startDate)) ||
      (endType === "COUNT" &&
        (!/^\d+$/.test(count) ||
          !Number.isSafeInteger(amount) ||
          amount < 1 ||
          amount > 2147483647)) ||
      !globalThis.crypto?.randomUUID
    ) {
      setMessage(
        es
          ? "Revisa los campos, las fechas y los límites de repetición."
          : "Check the fields, dates and recurrence limits.",
      );
      return;
    }
    const end: End =
      endType === "UNTIL"
        ? { type: "UNTIL", date: until }
        : endType === "COUNT"
          ? { type: "COUNT", count: amount }
          : { type: "NEVER" };
    const template = {
      ...draft.template,
      title: clean[0],
      reason: clean[1],
      place: clean[2],
      address: address.trim() || undefined,
      modality,
      customModalityId:
        modality === "CUSTOM" ? customModalityId.toLowerCase() : undefined,
      meetingLink: modality === "VIRTUAL" ? meetingLink.trim() || null : null,
      phoneNumber: modality === "PHONE" ? phoneNumber.trim() || null : null,
      categoryIds,
      type: temporalType,
      startDate,
      priority,
      visibility,
      ...(temporalType === "ALL_DAY" ? { endDate, busy: busyDay } : {}),
    };
    if (temporalType === "DATE_ONLY") {
      delete template.endDate;
      delete template.busy;
    }
    const rule = { ...draft.rule, startDate, frequency, interval: n, end };
    setMessage("");
    setPending({
      requestKey: globalThis.crypto.randomUUID(),
      baseVersion: draft.version,
      template,
      rule,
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
      const response = await session.write(
        `/api/v1/civil-series-drafts/${encodeURIComponent(draft.id)}/edit`,
        pending,
      );
      if (!live.current) return;
      if (!response || response.status === 401) {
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
  const button = (
    label: string,
    action: () => void,
    disabled = false,
    selected?: boolean,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{
        disabled,
        ...(selected === undefined ? {} : { selected }),
      }}
      disabled={disabled}
      onPress={action}
      style={[
        themed.outline,
        { padding: 8, borderWidth: 1, opacity: disabled ? 0.6 : 1 },
      ]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  const field = (
    label: string,
    value: string,
    change: (value: string) => void,
    numeric = false,
  ) => (
    <View>
      <Text style={themed.text}>{label}</Text>
      <TextInput
        placeholderTextColor={palette.muted}
        accessibilityLabel={label}
        value={value}
        editable={!pending}
        keyboardType={numeric ? "number-pad" : "default"}
        maxLength={numeric ? 10 : 4096}
        onChangeText={change}
        style={[themed.input, { borderWidth: 1, padding: 8 }]}
      />
    </View>
  );
  const choices = (
    label: string,
    values: Array<[string, string]>,
    selected: string,
    change: (value: string) => void,
  ) => (
    <View>
      <Text style={themed.text}>{label}</Text>
      {values.map(([value, text]) => (
        <View key={value}>
          {button(
            `${selected === value ? "✓ " : ""}${text}`,
            () => change(value),
            !!pending,
            selected === value,
          )}
        </View>
      ))}
    </View>
  );
  return (
    <View style={{ gap: 8 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Editar borrador" : "Edit draft"}
      </Text>
      {message ? (
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
      {!open &&
        button(es ? "Editar borrador" : "Edit draft", () => {
          setMessage("");
          setOpen(true);
        })}
      {open && (
        <>
          <Text style={themed.text}>
            {es
              ? "La serie seguirá inactiva. Las fechas usan AAAA-MM-DD."
              : "The series remains inactive. Dates use YYYY-MM-DD."}
          </Text>
          {field(es ? "Título" : "Title", title, setTitle)}
          {field(es ? "Motivo" : "Reason", reason, setReason)}
          {field(es ? "Lugar" : "Place", place, setPlace)}
          {field(es ? "Dirección" : "Address", address, setAddress)}
          {choices(
            es ? "Modalidad" : "Modality",
            [
              ["IN_PERSON", es ? "Presencial" : "In person"],
              ["VIRTUAL", "Virtual"],
              ["PHONE", es ? "Telefónica" : "Phone"],
              ["CUSTOM", es ? "Personalizada" : "Custom"],
            ],
            modality,
            setModality,
          )}
          {modality === "VIRTUAL" &&
            field(
              es ? "Enlace de reunión" : "Meeting link",
              meetingLink,
              setMeetingLink,
            )}
          {modality === "PHONE" &&
            field(
              es ? "Teléfono" : "Phone number",
              phoneNumber,
              setPhoneNumber,
            )}
          {modality === "CUSTOM" && (
            <CustomModalitySelector
              locale={locale}
              session={session}
              selected={customModalityId}
              onChange={setCustomModalityId}
              disabled={!!pending}
              onUnauthorized={onUnauthorized}
            />
          )}
          <Text style={themed.text}>
            {es ? "Categorías seleccionadas" : "Selected categories"}:{" "}
            {categoryIds.join(", ") || "—"}
          </Text>
          {categoryIds.map((id) => (
            <View key={id}>
              {button(
                (es ? "Quitar categoría " : "Remove category ") + id,
                () =>
                  setCategoryIds(categoryIds.filter((value) => value !== id)),
                !!pending,
              )}
            </View>
          ))}
          <CreateCategorySelector
            locale={locale}
            session={session}
            selected={categoryIds}
            onChange={setCategoryIds}
            disabled={!!pending}
            preserveSelection
            onUnauthorized={onUnauthorized}
          />
          {choices(
            es ? "Tipo de fecha" : "Date type",
            [
              ["DATE_ONLY", es ? "Solo fecha" : "Date only"],
              ["ALL_DAY", es ? "Todo el día" : "All day"],
            ],
            temporalType,
            (value) => setTemporalType(value as "DATE_ONLY" | "ALL_DAY"),
          )}
          {field(es ? "Fecha inicial" : "Start date", startDate, setStartDate)}
          {temporalType === "ALL_DAY" && (
            <>
              {field(
                es ? "Fecha final exclusiva" : "Exclusive end date",
                endDate,
                setEndDate,
              )}
              {button(
                (busyDay ? "✓ " : "") +
                  (es ? "Mostrar como ocupado" : "Show as busy"),
                () => setBusyDay(!busyDay),
                !!pending,
                busyDay,
              )}
            </>
          )}
          {choices(
            es ? "Prioridad" : "Priority",
            [
              ["LOW", es ? "Baja" : "Low"],
              ["NORMAL", "Normal"],
              ["HIGH", es ? "Alta" : "High"],
              ["URGENT", es ? "Urgente" : "Urgent"],
            ],
            priority,
            setPriority,
          )}
          {choices(
            es ? "Visibilidad" : "Visibility",
            [
              ["PRIVATE", es ? "Privada" : "Private"],
              ["SHARED", es ? "Compartida" : "Shared"],
            ],
            visibility,
            setVisibility,
          )}
          {choices(
            es ? "Frecuencia" : "Frequency",
            [
              ["DAILY", es ? "Diaria" : "Daily"],
              ["WEEKLY", es ? "Semanal" : "Weekly"],
              ["MONTHLY", es ? "Mensual" : "Monthly"],
              ["YEARLY", es ? "Anual" : "Yearly"],
            ],
            frequency,
            setFrequency,
          )}
          {field(es ? "Intervalo" : "Interval", interval, setInterval, true)}
          {choices(
            es ? "Finaliza" : "Ends",
            [
              ["NEVER", es ? "Sin fecha final" : "No end date"],
              ["UNTIL", es ? "En una fecha" : "On a date"],
              [
                "COUNT",
                es
                  ? "Tras un número de ocurrencias"
                  : "After a number of occurrences",
              ],
            ],
            endType,
            (value) => setEndType(value as End["type"]),
          )}
          {endType === "UNTIL" &&
            field(es ? "Última fecha" : "Last date", until, setUntil)}
          {endType === "COUNT" &&
            field(
              es ? "Número de ocurrencias" : "Number of occurrences",
              count,
              setCount,
              true,
            )}
          {!pending ? (
            <>
              {button(es ? "Revisar cambios" : "Review changes", prepare)}
              {button(es ? "Cancelar" : "Cancel", () => setOpen(false))}
            </>
          ) : (
            <>
              <Text style={themed.text}>
                {es
                  ? "Confirma los cambios al borrador inactivo."
                  : "Confirm changes to the inactive draft."}
              </Text>
              <Text style={themed.text}>
                {pending.template.title} · {pending.template.reason} ·{" "}
                {pending.template.place}
              </Text>
              <Text style={themed.text}>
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
              </Text>
              <Text style={themed.text}>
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
              </Text>
              <Text style={themed.text}>
                {es ? "Prioridad y visibilidad" : "Priority and visibility"}:{" "}
                {pending.template.priority} · {pending.template.visibility}
              </Text>
              <Text style={themed.text}>
                {es ? "Categorías" : "Categories"}:{" "}
                {pending.template.categoryIds?.join(", ") || "—"}
              </Text>
              <Text style={themed.text}>
                {es ? "Recurrencia" : "Recurrence"}: {pending.rule.frequency} /{" "}
                {pending.rule.interval} · {pending.rule.end.type}
                {pending.rule.end.date ? " · " + pending.rule.end.date : ""}
                {pending.rule.end.count ? " · " + pending.rule.end.count : ""}
              </Text>
              {button(
                sent
                  ? es
                    ? "Reintentar"
                    : "Retry"
                  : es
                    ? "Guardar cambios"
                    : "Save changes",
                () => void save(),
                busy,
              )}
              {!sent &&
                button(
                  es ? "Volver" : "Back",
                  () => {
                    setPending(null);
                    onLockChange(false);
                  },
                  busy,
                )}
            </>
          )}
        </>
      )}
    </View>
  );
}
