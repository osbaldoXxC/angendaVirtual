// Isolated Metro entry for the M02 emulator laboratory.
// App.tsx never imports this module and no request falls through to the network.
import { registerRootComponent } from "expo";
import { useState } from "react";
import { Pressable, Text, View, useColorScheme } from "react-native";
import { NativeThemeProvider } from "../../src/native-theme";
import { MobileApp } from "../../src/MobileApp";

const origin = "https://agenda.example.invalid";
const access = "A".repeat(43);
const refresh = ["B", "C", "D"].map((value) => value.repeat(42) + "E");
const sessionId = "00000000-0000-4000-8000-000000000016";
const calendarId = "00000000-0000-4000-8000-000000000017";
const appointmentId = "00000000-0000-4000-8000-000000000018";
const noticeId = "00000000-0000-4000-8000-000000000019";
let generation = -1;
let revoked = false;
const requestKeyPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
let appointment = {
  id: appointmentId,
  version: 1,
  title: "Cita ficticia M02",
  startsAt: new Date(
    Math.floor(Date.now() / 60_000) * 60_000 + 15 * 60_000,
  ).toISOString(),
  endsAt: null,
  visibility: "PRIVATE",
  reason: "Ensayo",
  place: "Local",
  modality: "VIRTUAL",
  timeZone: "UTC",
  priority: "NORMAL",
  cancelledAt: null,
  completedAt: null,
};
const acceptedEdits = new Map<string, string>();
function normalizeFields(fields: object) {
  return JSON.stringify(
    Object.entries(fields).sort(([left], [right]) => left.localeCompare(right)),
  );
}
const response = (status: number, value?: unknown) =>
  new Response(value === undefined ? null : JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });

globalThis.fetch = async (input, options) => {
  if (typeof input !== "string" || !input.startsWith(origin + "/api/v1/"))
    return response(403);
  const path = input.slice(origin.length);
  const payload =
    typeof options?.body === "string" ? JSON.parse(options.body) : {};
  if (path === "/api/v1/auth/login")
    return payload.email === "demo@example.invalid" &&
      payload.password === "demo"
      ? response(202, { challengeId: "lab", attemptToken: "synthetic" })
      : response(401);
  if (
    path === "/api/v1/auth/login/verify" &&
    payload.code === "ABCDEFGH" &&
    payload.challengeId === "lab"
  ) {
    generation = 0;
    return response(200, {
      accessToken: access,
      refreshToken: refresh[generation],
    });
  }
  if (path === "/api/v1/auth/refresh" || path === "/api/v1/auth/logout") {
    const previous = refresh.indexOf(payload.refreshToken);
    if (previous < 0 || (generation !== -1 && previous !== generation))
      return response(401);
    if (path.endsWith("/logout")) {
      generation = -2;
      return response(204);
    }
    generation = (previous + 1) % refresh.length;
    return response(200, {
      accessToken: access,
      refreshToken: refresh[generation],
    });
  }
  if (
    generation < 0 ||
    new Headers(options?.headers).get("Authorization") !== "Bearer " + access
  )
    return response(401);
  if (path === "/api/v1/auth/sessions")
    return response(200, { currentSessionId: sessionId, sessions: [] });
  if (path === "/api/v1/appointment-search/" && payload.type === "TIMED") {
    const start = Date.parse(payload.rangeStart);
    const end = Date.parse(payload.rangeEnd);
    const instant = Date.parse(appointment.startsAt);
    return response(200, {
      items: start <= instant && instant < end ? [appointment] : [],
      nextCursor: null,
    });
  }
  if (path.startsWith("/api/v1/appointments/civil/range/"))
    return response(200, { items: [], nextCursor: null });
  if (path === "/api/v1/appointments/" + appointmentId + "/edit") {
    if (
      typeof payload.requestKey !== "string" ||
      !requestKeyPattern.test(payload.requestKey) ||
      typeof payload.title !== "string" ||
      !payload.title.trim()
    )
      return response(400);
    const identity = normalizeFields(payload);
    const prior = acceptedEdits.get(payload.requestKey);
    if (prior !== undefined) return response(prior === identity ? 200 : 409);
    if (payload.baseVersion !== appointment.version) return response(412);
    // This case exercises a rename, not changes to dates or other columns.
    const { requestKey, title, baseVersion, ...fields } = payload;
    const expectedFields = {
      discardReminders: true,
      reason: appointment.reason,
      place: appointment.place,
      modality: appointment.modality,
      meetingLink: null,
      phoneNumber: null,
      priority: appointment.priority,
      visibility: appointment.visibility,
      timeZone: appointment.timeZone,
      startsAt: appointment.startsAt,
    };
    if (normalizeFields(fields) !== normalizeFields(expectedFields))
      return response(400);
    acceptedEdits.set(requestKey, identity);
    appointment = { ...appointment, title, version: baseVersion + 1 };
    return response(200);
  }
  if (path === "/api/v1/appointments/list")
    return response(200, {
      calendarId,
      items: [appointment],
      nextCursor: null,
    });
  if (path === "/api/v1/appointments/" + appointmentId)
    return response(200, appointment);
  if (path === "/api/v1/notifications/")
    return revoked
      ? response(403)
      : response(200, {
          items: [
            {
              id: noticeId,
              kind: "ASSIGNMENT_CREATED",
              createdAt: "2026-12-17T15:00:00.000Z",
            },
          ],
          nextCursor: null,
        });
  if (path === "/api/v1/notifications/" + noticeId + "/assigned-appointment")
    return revoked
      ? response(403)
      : response(200, {
          title: "Detalle ficticio M02",
          startsAt: "2026-12-17T16:00:00.000Z",
        });
  // A real push token is never registered by this laboratory.
  if (path.startsWith("/api/v1/push-devices/")) return response(403);
  return response(404);
};

function Lab() {
  const [accessRevoked, setAccessRevoked] = useState(false);
  const scheme = useColorScheme();
  return (
    <View style={{ flex: 1, paddingTop: 32 }}>
      <Text>Laboratorio M02 · Datos ficticios</Text>
      <Text>Inicio sintético: {appointment.startsAt}</Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          revoked = true;
          setAccessRevoked(true);
        }}
      >
        <Text>
          {accessRevoked
            ? "Acceso ficticio revocado"
            : "Revocar acceso ficticio"}
        </Text>
      </Pressable>
      <NativeThemeProvider systemScheme={scheme}>
        <MobileApp apiOrigin={origin} />
      </NativeThemeProvider>
    </View>
  );
}
registerRootComponent(Lab);
