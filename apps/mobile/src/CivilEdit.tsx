import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { CreateCategorySelector } from "./CreateCategorySelector";
import { CustomModalitySelector } from "./CustomModalitySelector";
import { Pressable, Text, TextInput, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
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
  session,
  appointmentId,
  onUnauthorized,
  onChanged,
  onPendingChange,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  appointmentId: string;
  onUnauthorized(): void;
  onChanged(): void;
  onPendingChange?(pending: boolean): void;
}) {
  const { themed, palette } = useNativeTheme();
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
      const response = await session.read(base);
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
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
      const response = await session.write(`${base}/edit`, body);
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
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
      requestKey: globalThis.crypto.randomUUID(),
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
  const button = (label: string, action: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy || disabled }}
      disabled={busy || disabled}
      onPress={action}
      style={[themed.outline, { padding: 10, borderWidth: 1 }]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 8 }}>
      {button(
        es ? "Editar datos" : "Edit details",
        () => void load(),
        !!pending,
      )}
      {message ? (
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
      {draft && (
        <>
          <Text style={themed.text}>
            {es
              ? "Disponible solo para fechas futuras inequívocas. No cambia fecha ni visibilidad. Las categorías retiradas se conservan y no pueden modificarse."
              : "Available only for unambiguously future dates. Date and visibility do not change. Retired categories are retained and cannot be changed."}
          </Text>
          {(
            [
              ["title", es ? "Título" : "Title"],
              ["reason", es ? "Motivo" : "Reason"],
              ["place", es ? "Lugar" : "Place"],
              ["address", es ? "Dirección" : "Address"],
            ] as const
          ).map(([key, label]) => (
            <View key={key}>
              <Text style={themed.text}>{label}</Text>
              <TextInput
                placeholderTextColor={palette.muted}
                accessibilityLabel={label}
                editable={!busy && !pending}
                value={draft[key]}
                maxLength={4096}
                onChangeText={(value) => update(key, value)}
                style={[themed.input, { borderWidth: 1, padding: 8 }]}
              />
            </View>
          ))}
          <Text style={themed.text}>{es ? "Modalidad" : "Modality"}</Text>
          {(
            [
              ["IN_PERSON", es ? "Presencial" : "In person"],
              ["VIRTUAL", "Virtual"],
              ["PHONE", es ? "Telefónica" : "Phone"],
              ["CUSTOM", es ? "Personalizada" : "Custom"],
            ] as const
          ).map(([value, label]) => (
            <View key={value}>
              {button(
                (draft.modality === value ? "✓ " : "") + label,
                () => update("modality", value),
                !!pending,
              )}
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
          <Text style={themed.text}>
            {es
              ? "Al cambiar de modalidad se eliminará el contacto incompatible al guardar."
              : "Changing modality removes the incompatible contact when saved."}
          </Text>
          {draft.modality === "CUSTOM" && (
            <CustomModalitySelector
              locale={locale}
              session={session}
              selected={draft.customModalityId}
              onChange={(value) => update("customModalityId", value)}
              disabled={busy || !!pending}
              onUnauthorized={onUnauthorized}
            />
          )}
          <Text style={themed.text}>{es ? "Prioridad" : "Priority"}</Text>
          {(
            [
              ["LOW", es ? "Baja" : "Low"],
              ["NORMAL", "Normal"],
              ["HIGH", es ? "Alta" : "High"],
              ["URGENT", es ? "Urgente" : "Urgent"],
            ] as const
          ).map(([value, label]) => (
            <View key={value}>
              {button(
                (draft.priority === value ? "✓ " : "") + label,
                () => update("priority", value),
                !!pending,
              )}
            </View>
          ))}
          <Text style={themed.text}>
            {es ? "Categorías seleccionadas" : "Selected categories"}:{" "}
            {categoryIds.join(", ") || "—"}
          </Text>
          <CreateCategorySelector
            locale={locale}
            session={session}
            selected={categoryIds}
            onChange={setCategoryIds}
            disabled={busy || !!pending}
            preserveSelection
            onUnauthorized={onUnauthorized}
          />
          {!pending &&
            button(es ? "Confirmar cambio" : "Confirm change", submit)}
        </>
      )}
      {pending &&
        button(
          es ? "Reintentar la misma solicitud" : "Retry the same request",
          () => void send(pending),
        )}
    </View>
  );
}
