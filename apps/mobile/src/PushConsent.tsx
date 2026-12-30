import { useNativeTheme } from "./native-theme";
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  AppState,
  Linking,
  Platform,
  Pressable,
  Text,
  View,
} from "react-native";
import Constants from "expo-constants";
import { randomUUID } from "expo-crypto";
import * as Notifications from "expo-notifications";
import type { Locale } from "./strings";
import type { createMobileSession } from "./session/mobile-session";
import { getPushDeviceId } from "./push-device-id";

type Registration = {
  requestKey: string;
  deviceId: string;
  token: string;
  consent: true;
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const tokenPattern =
  /^(?:ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]{1,256}\]$/;
type ConsentProps = {
  locale: Locale;
  session: ReturnType<typeof createMobileSession>;
  onUnauthorized(): void;
};

// A foreground lock can unmount the screen while a server mutation is still in
// flight. Keep its lifetime tied to the transport, across screen remounts.
const deviceWrites = new WeakSet<ConsentProps["session"]>();
const writeListeners = new Set<() => void>();

function subscribeToDeviceWrites(listener: () => void) {
  writeListeners.add(listener);
  return () => {
    writeListeners.delete(listener);
  };
}

async function writeDevice(
  session: ConsentProps["session"],
  path: "/api/v1/push-devices/register" | "/api/v1/push-devices/revoke",
  body: object,
) {
  if (deviceWrites.has(session)) throw new Error("Device update in progress");
  deviceWrites.add(session);
  try {
    for (const listener of writeListeners) listener();
    return await session.write(path, body);
  } finally {
    deviceWrites.delete(session);
    for (const listener of writeListeners) listener();
  }
}

export function PushConsent(props: ConsentProps) {
  const [boundary, setBoundary] = useState({
    session: props.session,
    epoch: 0,
  });
  if (boundary.session !== props.session) {
    setBoundary({ session: props.session, epoch: boundary.epoch + 1 });
    return null;
  }
  return <SessionConsent key={boundary.epoch} {...props} />;
}

function SessionConsent({ locale, session, onUnauthorized }: ConsentProps) {
  const { themed } = useNativeTheme();
  const es = locale === "es-MX";
  const [active, setActive] = useState(AppState.currentState === "active");
  const [preparing, setPreparing] = useState(false);
  const writing = useSyncExternalStore(subscribeToDeviceWrites, () =>
    deviceWrites.has(session),
  );
  const busy = preparing || writing;
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<Registration | null>(null);
  const [denied, setDenied] = useState(false);
  const flight = useRef(false);
  const generation = useRef(0);
  const projectId: unknown =
    Constants.expoConfig?.extra?.eas?.projectId ??
    Constants.easConfig?.projectId;
  const configured = typeof projectId === "string" && uuid.test(projectId);
  useLayoutEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      setActive(state === "active");
      if (state !== "active") {
        generation.current++;
        flight.current = false;
        setPending(null);
        setPreparing(false);
        setDenied(false);
        setMessage("");
      }
    });
    setActive(AppState.currentState === "active");
    return () => {
      generation.current++;
      listener.remove();
    };
  }, []);
  if (!active) return null;
  async function sendRegistration(body: Registration) {
    if (
      flight.current ||
      deviceWrites.has(session) ||
      AppState.currentState !== "active"
    )
      return;
    flight.current = true;
    setPreparing(true);
    setMessage("");
    const turn = generation.current;
    try {
      const permission = await Notifications.getPermissionsAsync();
      if (turn !== generation.current) return;
      if (permission.status !== "granted") {
        setPending(null);
        setDenied(true);
        setMessage(
          es
            ? "El permiso ya no está concedido. El buzón interno sigue disponible. Puedes desactivar el registro de este dispositivo."
            : "Permission is no longer granted. The internal inbox remains available. You can disable registration for this device.",
        );
        return;
      }
      const response = await writeDevice(
        session,
        "/api/v1/push-devices/register",
        body,
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        setPending(null);
        onUnauthorized();
        return;
      }
      if (response.status === 204) {
        setPending(null);
        setMessage(
          es
            ? "Registro confirmado. Esto no confirma la entrega de avisos."
            : "Registration confirmed. This does not confirm notification delivery.",
        );
        return;
      }
      if ([400, 404, 409].includes(response.status)) {
        setPending(null);
        setMessage(
          es
            ? "No se pudo registrar el dispositivo; revisa la configuración o vuelve a comenzar."
            : "The device could not be registered; check configuration or start again.",
        );
        return;
      }
      setMessage(
        es
          ? "No se pudo confirmar el registro. Puedes reintentar la misma solicitud o desactivar el dispositivo."
          : "Registration could not be confirmed. Retry the same request or disable the device.",
      );
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "No se pudo confirmar el registro. Puedes reintentar la misma solicitud o desactivar el dispositivo."
            : "Registration could not be confirmed. Retry the same request or disable the device.",
        );
    } finally {
      if (turn === generation.current) {
        flight.current = false;
        setPreparing(false);
      }
    }
  }
  async function enable() {
    if (
      flight.current ||
      deviceWrites.has(session) ||
      pending ||
      AppState.currentState !== "active"
    )
      return;
    if (!configured) {
      setMessage(
        es
          ? "Falta configurar el proyecto Expo para este dispositivo."
          : "The Expo project is not configured for this device.",
      );
      return;
    }
    flight.current = true;
    setPreparing(true);
    setDenied(false);
    setMessage("");
    const turn = generation.current;
    try {
      if (Platform.OS === "android")
        await Notifications.setNotificationChannelAsync("agenda", {
          name: es ? "Avisos de agenda" : "Agenda notifications",
          importance: Notifications.AndroidImportance.DEFAULT,
        });
      if (turn !== generation.current) return;
      let permission = await Notifications.getPermissionsAsync();
      if (turn !== generation.current) return;
      if (permission.status !== "granted" && permission.canAskAgain)
        permission = await Notifications.requestPermissionsAsync();
      if (turn !== generation.current) return;
      if (permission.status !== "granted") {
        setDenied(true);
        setMessage(
          es
            ? "No se concedió el permiso. El buzón interno sigue disponible."
            : "Permission was not granted. The internal inbox remains available.",
        );
        return;
      }
      const requestKey = randomUUID();
      if (!uuid.test(requestKey)) throw Error("Key unavailable");
      const token = (
        await Notifications.getExpoPushTokenAsync({
          projectId: projectId as string,
        })
      ).data;
      if (turn !== generation.current) return;
      if (!tokenPattern.test(token)) throw Error("Invalid push token");
      const deviceId = await getPushDeviceId(true);
      if (turn !== generation.current) return;
      if (!deviceId) throw Error("Device unavailable");
      const body: Registration = { requestKey, deviceId, token, consent: true };
      setPending(body);
      flight.current = false;
      setPreparing(false);
      await sendRegistration(body);
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "No se pudo preparar el registro. Revisa la configuración y vuelve a intentarlo."
            : "Could not prepare registration. Check configuration and try again.",
        );
    } finally {
      if (turn === generation.current) {
        flight.current = false;
        setPreparing(false);
      }
    }
  }
  async function disable() {
    if (
      flight.current ||
      deviceWrites.has(session) ||
      AppState.currentState !== "active"
    )
      return;
    flight.current = true;
    setPreparing(true);
    setMessage("");
    const turn = generation.current;
    try {
      const deviceId = pending?.deviceId ?? (await getPushDeviceId(false));
      if (turn !== generation.current) return;
      if (!deviceId) {
        setPending(null);
        setMessage(
          es
            ? "No se encontró un identificador local; no se puede confirmar la desactivación."
            : "No local identifier was found; deactivation cannot be confirmed.",
        );
        return;
      }
      setPending(null);
      const response = await writeDevice(
        session,
        "/api/v1/push-devices/revoke",
        {
          deviceId,
        },
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        setPending(null);
        onUnauthorized();
        return;
      }
      if (response.status === 204) {
        setPending(null);
        setMessage(
          es
            ? "Registro del dispositivo desactivado. El buzón interno sigue disponible. El permiso del sistema se cambia en ajustes."
            : "Device registration disabled. The internal inbox remains available. System permission is changed in settings.",
        );
        return;
      }
      setMessage(
        es
          ? "No se pudo confirmar la desactivación. Puedes intentarla de nuevo."
          : "Deactivation could not be confirmed. You can retry.",
      );
    } catch {
      if (turn === generation.current)
        setMessage(
          es
            ? "No se pudo confirmar la desactivación. Puedes intentarla de nuevo."
            : "Deactivation could not be confirmed. You can retry.",
        );
    } finally {
      if (turn === generation.current) {
        flight.current = false;
        setPreparing(false);
      }
    }
  }
  const button = (label: string, action: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy || disabled, busy }}
      disabled={busy || disabled}
      onPress={action}
      style={[
        themed.outline,
        {
          padding: 12,
          borderWidth: 1,
          opacity: busy || disabled ? 0.6 : 1,
        },
      ]}
    >
      <Text style={themed.text}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ padding: 12, gap: 10 }}>
      <Text style={themed.text} accessibilityRole="header">
        {es ? "Notificaciones push" : "Push notifications"}
      </Text>
      <Text style={themed.text}>
        {es
          ? "Solo se solicitará permiso al elegir Activar. El buzón interno funciona sin push; los avisos no tienen entrega garantizada."
          : "Permission is requested only when you choose Enable. The internal inbox works without push; delivery is not guaranteed."}
      </Text>
      <Text style={themed.text}>
        {es
          ? "El envío push todavía no está habilitado."
          : "Push delivery is not enabled yet."}
      </Text>
      {!configured && (
        <Text style={themed.text}>
          {es
            ? "Falta el identificador del proyecto Expo y la configuración de plataforma."
            : "The Expo project identifier and platform setup are missing."}
        </Text>
      )}
      {message ? (
        <Text style={themed.text} accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
      {!pending &&
        button(
          es ? "Activar en este dispositivo" : "Enable on this device",
          () => void enable(),
          !configured,
        )}
      {pending &&
        button(
          es ? "Reintentar el mismo registro" : "Retry the same registration",
          () => void sendRegistration(pending),
        )}
      {button(
        es ? "Desactivar en este dispositivo" : "Disable on this device",
        () => void disable(),
      )}
      {denied &&
        button(
          es ? "Abrir ajustes del sistema" : "Open system settings",
          () => {
            void Linking.openSettings().catch(() => {});
          },
        )}
    </View>
  );
}
