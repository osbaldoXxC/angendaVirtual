// Lab-only Metro entry. App.tsx never imports this module.
import { registerRootComponent } from "expo";
import { Text, View } from "react-native";
import { MobileApp } from "../../src/MobileApp";

const origin = "https://agenda.example.invalid";
const accessToken = "A".repeat(43);
const credentials = ["B", "C", "D"].map((c) => c.repeat(42) + "E");
const appointmentId = "00000000-0000-4000-8000-000000000015";
const sessionId = "00000000-0000-4000-8000-000000000016";
let generation = -1;
const response = (status: number, body?: unknown) =>
  new Response(body ? JSON.stringify(body) : null, {
    status,
    headers: { "Content-Type": "application/json" },
  });

// This entry owns the entire fixture process. Never fall through to the network.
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
      accessToken,
      refreshToken: credentials[generation],
    });
  }
  if (path === "/api/v1/auth/refresh" || path === "/api/v1/auth/logout") {
    const previous = credentials.indexOf(payload.refreshToken);
    if (previous < 0 || (generation !== -1 && previous !== generation))
      return response(401);
    if (path.endsWith("/logout")) {
      generation = -2;
      return response(204);
    }
    generation = (previous + 1) % credentials.length;
    return response(200, {
      accessToken,
      refreshToken: credentials[generation],
    });
  }
  if (
    generation < 0 ||
    new Headers(options?.headers).get("Authorization") !==
      "Bearer " + accessToken
  )
    return response(401);
  if (path === "/api/v1/auth/sessions")
    return response(200, { currentSessionId: sessionId, sessions: [] });
  const item = {
    id: appointmentId,
    version: 1,
    title: "Cita de prueba " + (generation + 1),
    startsAt: new Date().toISOString(),
    endsAt: null,
    visibility: "PRIVATE",
    reason: "Ensayo",
    place: "Local",
  };
  if (path === "/api/v1/appointments/list")
    return response(200, {
      calendarId: "00000000-0000-4000-8000-000000000017",
      items: [item],
      nextCursor: null,
    });
  if (path === "/api/v1/appointments/" + appointmentId)
    return response(200, item);
  return response(404);
};

function Lab() {
  return (
    <View style={{ flex: 1, paddingTop: 32 }}>
      <Text
        style={{
          textAlign: "center",
          color: "#402580",
          backgroundColor: "#f0edfc",
          padding: 8,
        }}
      >
        Laboratorio T-015 · Solo datos ficticios
      </Text>
      <MobileApp apiOrigin={origin} />
    </View>
  );
}
registerRootComponent(Lab);
