import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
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
  cancelledAt?: string | null;
  completedAt?: string | null;
};
export function CivilAppointments({
  locale,
  calendarId,
  ownerId,
  session,
  onUnauthorized,
  createOnly,
  onClose,
  onCreated,
}: {
  locale: Locale;
  calendarId: string;
  ownerId?: string;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
  createOnly?: Civil["type"];
  onClose?(): void;
  onCreated?(): void;
}) {
  const { themed, palette } = useNativeTheme();
  const es = locale === "es-MX";
  const [draft, setDraft] = useState({
    calendarId,
    title: "",
    reason: "",
    place: "",
    address: "",
    meetingLink: "",
    phoneNumber: "",
    modality: "IN_PERSON",
    priority: "NORMAL",
    visibility: "PRIVATE",
    type: createOnly ?? "DATE_ONLY",
    startDate: "",
    endDate: "",
    busy: true,
  });
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [customModalityId, setCustomModalityId] = useState("");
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
      const response = await session.read(
        ownerId
          ? `/api/v1/shared-agendas/${encodeURIComponent(ownerId)}/civil/${encodeURIComponent(r.start)}/${encodeURIComponent(r.end)}${next ? `/${encodeURIComponent(next)}` : ""}`
          : `/api/v1/appointments/civil/range/${encodeURIComponent(r.start)}/${encodeURIComponent(r.end)}${next ? `/${encodeURIComponent(next)}` : ""}`,
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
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
      const response = await session.write(
        ownerId
          ? `/api/v1/appointments/delegated-civil/${encodeURIComponent(ownerId)}`
          : "/api/v1/appointments/civil",
        body,
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        onUnauthorized();
        return;
      }
      if (response.status === 200 || response.status === 201) {
        const data = await response.json();
        if (turn !== generation.current) return;
        if (typeof data.id !== "string") throw Error();
        setPending(null);
        setMessage((es ? "Cita creada: " : "Appointment created: ") + data.id);
        setLoaded(false);
        setItems([]);
        setCursor(null);
        onCreated?.();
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
      (!ownerId && !(createOnly ? calendarId : draft.calendarId).trim()) ||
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
      ...(ownerId
        ? {}
        : { calendarId: createOnly ? calendarId : draft.calendarId }),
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
  const button = (label: string, action: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy || disabled}
      accessibilityState={{ disabled: busy || disabled }}
      onPress={action}
      style={[
        themed.outline,
        {
          padding: 10,
          borderWidth: 1,
          opacity: busy || disabled ? 0.6 : 1,
        },
      ]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  const input = (
    label: string,
    value: string,
    change: (value: string) => void,
  ) => (
    <View>
      <Text style={themed.text}>{label}</Text>
      <TextInput
        placeholderTextColor={palette.muted}
        accessibilityLabel={label}
        editable={!busy && !pending}
        value={value}
        onChangeText={change}
        style={[themed.input, { borderWidth: 1, padding: 8 }]}
      />
    </View>
  );
  return (
    <View style={{ padding: 12, gap: 8 }}>
      {!ownerId && !createOnly && (
        <RecurrencePreview
          locale={locale}
          session={session}
          onUnauthorized={onUnauthorized}
          template={{
            calendarId: draft.calendarId,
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
      {!ownerId && !createOnly && (
        <SavedSeriesDrafts
          locale={locale}
          session={session}
          onUnauthorized={onUnauthorized}
        />
      )}
      <Text style={themed.text} accessibilityRole="header">
        {ownerId
          ? es
            ? "Citas compartidas sin hora"
            : "Shared appointments without a time"
          : es
            ? "Citas sin hora"
            : "Appointments without a time"}
      </Text>
      {message ? (
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
      {(
        [
          ["calendarId", es ? "Agenda" : "Calendar"],
          ["title", es ? "Título" : "Title"],
          ["reason", es ? "Motivo" : "Reason"],
          ["place", es ? "Lugar" : "Place"],
          ["address", es ? "Dirección" : "Address"],
        ] as const
      )
        .filter(([key]) => (!ownerId && !createOnly) || key !== "calendarId")
        .map(([key, label]) => (
          <View key={key}>
            {input(label, draft[key], (value) => update(key, value))}
          </View>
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
            (!ownerId || key !== "visibility") &&
            (!createOnly || key !== "type"),
        )
        .map(([key, label, choices]) => (
          <View key={key}>
            <Text style={themed.text}>{label}</Text>
            {choices.map(([value, text]) => (
              <View key={value}>
                {button(
                  (draft[key] === value ? "✓ " : "") + text,
                  () => update(key, value),
                  !!pending,
                )}
              </View>
            ))}
          </View>
        ))}
      {draft.modality === "VIRTUAL" && (
        <>
          <Text style={themed.text}>
            {locale === "es-MX"
              ? "Enlace de reunión (opcional)"
              : "Meeting link (optional)"}
          </Text>
          <TextInput
            placeholderTextColor={palette.muted}
            accessibilityLabel={
              locale === "es-MX" ? "Enlace de reunión" : "Meeting link"
            }
            editable={!busy && !pending}
            maxLength={4096}
            value={draft.meetingLink}
            onChangeText={(value) => update("meetingLink", value)}
            style={[themed.input, { borderWidth: 1, padding: 8 }]}
          />
        </>
      )}
      {draft.modality === "PHONE" && (
        <>
          <Text style={themed.text}>
            {locale === "es-MX"
              ? "Teléfono (opcional)"
              : "Phone number (optional)"}
          </Text>
          <TextInput
            placeholderTextColor={palette.muted}
            accessibilityLabel={
              locale === "es-MX" ? "Teléfono" : "Phone number"
            }
            editable={!busy && !pending}
            maxLength={4096}
            value={draft.phoneNumber}
            onChangeText={(value) => update("phoneNumber", value)}
            style={[themed.input, { borderWidth: 1, padding: 8 }]}
          />
        </>
      )}
      {draft.modality === "CUSTOM" && (
        <CustomModalitySelector
          locale={locale}
          session={session}
          ownerId={ownerId}
          selected={customModalityId}
          onChange={setCustomModalityId}
          disabled={busy || !!pending}
          onUnauthorized={onUnauthorized}
        />
      )}
      {input(
        es ? "Fecha inicial AAAA-MM-DD" : "Start date YYYY-MM-DD",
        draft.startDate,
        (value) => update("startDate", value),
      )}
      {draft.type === "ALL_DAY" && (
        <>
          {input(
            es
              ? "Fecha final exclusiva AAAA-MM-DD"
              : "Exclusive end date YYYY-MM-DD",
            draft.endDate,
            (value) => update("endDate", value),
          )}
          {button(
            (draft.busy ? "✓ " : "") + (es ? "Ocupado" : "Busy"),
            () => update("busy", !draft.busy),
            !!pending,
          )}
        </>
      )}
      <CreateCategorySelector
        locale={locale}
        session={session}
        ownerId={ownerId}
        selected={categoryIds}
        onChange={setCategoryIds}
        disabled={busy || !!pending}
        onUnauthorized={onUnauthorized}
      />
      {button(es ? "Crear cita" : "Create appointment", create, !!pending)}
      {pending &&
        button(
          es ? "Reintentar la misma solicitud" : "Retry the same request",
          () => void send(pending),
        )}
      {onClose &&
        button(
          es ? "Volver a la agenda" : "Back to agenda",
          onClose,
          !!pending,
        )}
      {!createOnly && (
        <>
          {input(
            es ? "Inicio del rango AAAA-MM-DD" : "Range start YYYY-MM-DD",
            range.start,
            (value) => setRange({ ...range, start: value }),
          )}
          {input(
            es
              ? "Fin exclusivo del rango AAAA-MM-DD"
              : "Exclusive range end YYYY-MM-DD",
            range.end,
            (value) => setRange({ ...range, end: value }),
          )}
          {button(
            es ? "Consultar" : "Load",
            () => {
              if (!range.start || !range.end || range.start >= range.end) {
                setMessage(es ? "Revisa el rango." : "Check the range.");
                return;
              }
              void load(range);
            },
            !!pending,
          )}
          {loaded && !items.length && (
            <Text style={themed.text}>
              {es
                ? "No hay citas en el rango."
                : "No appointments in this range."}
            </Text>
          )}
          {items.map((item) => (
            <View key={item.id}>
              <Text style={themed.text}>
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
                  ? " – " +
                    item.endDate +
                    (es ? " (fin exclusivo)" : " (exclusive end)")
                  : ""}{" "}
                · {item.reason} · {item.place}
                {item.customModalityName
                  ? ` · ${item.customModalityName}`
                  : ""}{" "}
                · {item.id}
                {item.categoryNames?.length
                  ? " · " + item.categoryNames.join(", ")
                  : ""}
              </Text>
              {ownerId && (
                <SharedCivilDetail
                  locale={locale}
                  session={session}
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
                        session={session}
                        appointmentId={item.id}
                        onUnauthorized={onUnauthorized}
                        onChanged={() => {
                          if (active) void load(active);
                        }}
                      />
                      <CivilDates
                        locale={locale}
                        session={session}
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
                      session={session}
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
                    session={session}
                    appointmentId={item.id}
                    onUnauthorized={onUnauthorized}
                  />
                  {!item.cancelledAt && !item.completedAt && (
                    <CivilCancellation
                      locale={locale}
                      session={session}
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
                      session={session}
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
                        locale={locale}
                        session={session}
                        id={item.id}
                        version={item.version}
                        operation={
                          item.visibility === "PRIVATE" ? "share" : "privatize"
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
                        session={session}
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
            </View>
          ))}
          {cursor &&
            active &&
            button(
              es ? "Cargar más" : "Load more",
              () => void load(active, cursor),
              !!pending,
            )}
          {!ownerId && (
            <CivilDeleted
              locale={locale}
              session={session}
              onUnauthorized={onUnauthorized}
              onChanged={() => {
                if (active) void load(active);
              }}
            />
          )}
        </>
      )}
    </View>
  );
}
