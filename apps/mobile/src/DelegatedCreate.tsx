import { useNativeTheme } from "./native-theme";
import { useEffect, useRef, useState } from "react";
import { CreateCategorySelector } from "./CreateCategorySelector";
import { CustomModalitySelector } from "./CustomModalitySelector";
import { Pressable, Text, TextInput, View } from "react-native";
import type { createMobileSession } from "./session/mobile-session";
import type { Locale } from "./strings";
export function DelegatedCreate({
  locale,
  session,
  ownerId,
  onUnauthorized,
  onCreated,
}: {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  ownerId: string;
  onUnauthorized(): void;
  onCreated(): void;
}) {
  const { themed, palette } = useNativeTheme();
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
    timeZone: "",
    startsAt: "",
    endsAt: "",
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
      const response = await session.write(
        `/api/v1/appointments/delegated/${encodeURIComponent(ownerId)}`,
        {
          ...body,
          ...(confirmation ? { overlapConfirmation: confirmation } : {}),
        },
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
      !draft.place.trim() ||
      !draft.timeZone.trim() ||
      !draft.startsAt.trim() ||
      (draft.modality === "CUSTOM" && !customModalityId) ||
      (draft.modality === "IN_PERSON" && !draft.address.trim())
    ) {
      setMessage(
        es
          ? "Completa los campos requeridos."
          : "Complete the required fields.",
      );
      return;
    }
    const body = {
      requestKey: globalThis.crypto.randomUUID(),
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
      timeZone: draft.timeZone,
      startsAt: draft.startsAt,
      ...(draft.endsAt.trim() ? { endsAt: draft.endsAt } : {}),
    };
    setPending(body);
    void send(body);
  }
  const update = (key: keyof typeof draft, value: string) =>
    setDraft((old) => ({ ...old, [key]: value }));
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
        es
          ? "Crear cita para este propietario"
          : "Create appointment for this owner",
        () => setOpen(!open),
        !!pending,
      )}
      {open && (
        <>
          <Text style={themed.text}>
            {es
              ? "Se creará como compartida. Escribe horas con desplazamiento y zona IANA, por ejemplo 2026-12-12T09:00:00-06:00 y America/Guatemala."
              : "The appointment will be shared. Enter timestamps with an explicit offset and an IANA time zone."}
          </Text>
          {message ? (
            <Text style={themed.text} accessibilityLiveRegion="polite">
              {message}
            </Text>
          ) : null}
          {(
            [
              ["title", es ? "Título" : "Title"],
              ["reason", es ? "Motivo" : "Reason"],
              ["place", es ? "Lugar" : "Place"],
              ["address", es ? "Dirección" : "Address"],
              ["timeZone", es ? "Zona IANA" : "IANA time zone"],
              [
                "startsAt",
                es ? "Inicio con desplazamiento" : "Start with offset",
              ],
              [
                "endsAt",
                es
                  ? "Fin con desplazamiento (opcional)"
                  : "End with offset (optional)",
              ],
            ] as const
          ).map(([key, label]) => (
            <View key={key}>
              <Text style={themed.text}>{label}</Text>
              <TextInput
                placeholderTextColor={palette.muted}
                accessibilityLabel={label}
                editable={!busy && !pending}
                value={draft[key]}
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
          <CreateCategorySelector
            locale={locale}
            session={session}
            ownerId={ownerId}
            selected={categoryIds}
            onChange={setCategoryIds}
            disabled={busy || !!pending}
            onUnauthorized={onUnauthorized}
          />
          {!pending && button(es ? "Crear cita" : "Create appointment", submit)}
          {pending &&
            button(
              overlap
                ? es
                  ? "Confirmar cruce y continuar"
                  : "Confirm overlap and continue"
                : es
                  ? "Reintentar la misma solicitud"
                  : "Retry the same request",
              () => void send(pending, overlap ?? undefined),
            )}
        </>
      )}
    </View>
  );
}
