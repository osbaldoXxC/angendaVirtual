import { act, mount } from "./coverage-mobile-controls";
import { it, vi, expect } from "vitest";
import { MobileApp } from "../src/MobileApp";
import { strings } from "../src/strings";
const mock = vi.hoisted(() => ({
  device: vi.fn(),
  session: vi.fn(),
  snapshot: vi.fn(),
  uuid: vi.fn(),
  validate: vi.fn(),
}));
vi.mock("expo-local-authentication", () => ({
  authenticateAsync: mock.device,
}));
vi.mock("expo-crypto", () => ({ randomUUID: mock.uuid }));
vi.mock("../src/session/mobile-session", () => ({
  createMobileSession: mock.session,
}));
vi.mock("../src/session/secure-refresh-store", () => ({
  secureRefreshStore: {},
}));
vi.mock("../src/PushConsent", () => ({ PushConsent: vi.fn() }));
vi.mock("../src/offline/sqlcipher-candidate", () => ({
  createAndroidOfflineSnapshot: mock.snapshot,
}));
vi.mock("../src/offline/android-persistent-clock-candidate", () => ({
  createOwnAgendaScopeRevalidator: mock.validate,
}));
const apiOrigin = "https://example.test",
  sessionId = "11111111-1111-4111-8111-111111111111",
  calendarId = "22222222-2222-4222-8222-222222222222",
  id = "33333333-3333-4333-8333-333333333333",
  other = "44444444-4444-4444-8444-444444444444";
const status = (status: number) => new Response(null, { status });
const list = () => Response.json({ calendarId, items: [], nextCursor: null });
function fixture() {
  const transport = {
    lock: vi.fn(),
    purge: vi.fn(),
    start: vi.fn(),
    verify: vi.fn(),
    signOut: vi.fn().mockResolvedValue(true),
    resumeAfterDeviceAuthentication: vi.fn().mockResolvedValue(true),
    loadCurrentSession: vi
      .fn()
      .mockResolvedValue({ status: "active", id: sessionId }),
    read: vi.fn(async (..._args: unknown[]): Promise<Response | null> =>
      list(),
    ),
    write: vi.fn(),
  };
  const offline = {
    lock: vi.fn(),
    purge: vi.fn().mockResolvedValue(true),
    open: vi.fn().mockResolvedValue(null),
    capture: vi.fn(),
    queue: vi.fn().mockResolvedValue(null),
    checkLease: vi
      .fn()
      .mockResolvedValue({ state: "valid", remainingMs: 50000 }),
    replaceSnapshot: vi.fn().mockResolvedValue(true),
  };
  mock.device.mockResolvedValue({ success: true });
  mock.session.mockReturnValue(transport);
  mock.snapshot.mockReturnValue(offline);
  return { transport, offline };
}
import traces from "../../../docs/operacion/evidencias/I02/T-030c/capture.json";
const timed = {
  id: other,
  title: "Cita",
  type: "TIMED",
  version: 2,
  startsAt: "2030-01-01T12:00:00Z",
  endsAt: null,
};
const civil = {
  id: calendarId,
  title: "Civil",
  type: "DATE_ONLY",
  version: 1,
  startDate: "2030-01-01",
};
const scope = { origin: apiOrigin, actorId: id, ownerId: id, sessionId };
const variants: Record<string, string[]> = {
  Revoked: ["null", "401", "403"],
  Failed: [
    "invalid",
    "500",
    "scope",
    "search",
    "401detail",
    "500detail",
    "changed",
    "network",
  ],
  Saved: [
    "complete",
    "stale",
    "403detail",
    "404detail",
    "comments",
    "assignment",
    "cursor",
    "repeat",
    "item",
    "partial",
  ],
};
for (const es of [true, false])
  for (const [key, steps] of Object.entries(traces))
    for (const v of variants[key] ?? ["normal"])
      it([es ? "es" : "en", key, v].join(" "), async () => {
        const { transport, offline } = fixture(),
          t = strings[es ? "es-MX" : "en-US"];
        const ui = await mount(() => MobileApp({ apiOrigin })),
          own = Promise.withResolvers<Response | null>();
        const check = vi.fn().mockResolvedValue(scope);
        mock.validate.mockReturnValue(check);
        if (v === "scope") check.mockResolvedValueOnce(null);
        if (v === "changed")
          check.mockResolvedValueOnce(scope).mockResolvedValueOnce(null);
        const saved = vi.fn();
        offline.capture.mockImplementation(async (_, run) => {
          if (key === "Existing") return "existing";
          const data = await run();
          if (!data) return "unavailable";
          saved(data);
          return "saved";
        });
        const page = (
          items: unknown[],
          nextCursor: string | null = null,
          revision = 2,
        ) => Response.json({ items, nextCursor, revision });
        transport.read.mockImplementation(async (path, query) => {
          if (path === "/api/v1/appointments/list") return list();
          if (path === "/api/v1/appointments/mine") return own.promise;
          if (path === "/api/v1/appointment-search/") {
            const type = (query as { type: string }).type;
            return v === "search"
              ? null
              : page(
                  type === "TIMED"
                    ? [timed]
                    : type === "DATE_ONLY"
                      ? [civil]
                      : [],
                );
          }
          if (path === "/api/v1/appointments/" + other)
            return v.endsWith("detail")
              ? status(Number(v.slice(0, 3)))
              : Response.json({
                  ...timed,
                  version: v === "stale" ? 3 : 2,
                  reason: "Control",
                  place: "Sala",
                  timeZone: "UTC",
                  modality: "VIRTUAL",
                  priority: "NORMAL",
                  visibility: "PRIVATE",
                });
          if (path === "/api/v1/change-requests/")
            return page([
              {},
              {
                role: "OWNER",
                ownerId: id,
                appointmentId: other,
                baseVersion: 2,
                status: "PENDING",
                id: sessionId,
              },
            ]);
          if (path === "/api/v1/assistant-links/")
            return page([
              {},
              { role: "OWNER", ownerId: id, assistantId: other },
            ]);
          if (String(path).endsWith("/assignments"))
            return page(
              [
                {
                  id: other,
                  assigneeId: id,
                  completedAt: null,
                  acknowledgment: es ? "pending" : "acknowledged",
                },
                {},
              ],
              null,
              v === "assignment" ? 3 : 2,
            );
          if (v === "comments") return status(403);
          if (v === "item") return page([null]);
          if (v === "cursor") return page([], "bad");
          if (v === "repeat") return page([], sessionId);
          if (v === "partial")
            return Response.json({ items: null, nextCursor: null });
          return String(path).endsWith("/comments")
            ? page([{}], sessionId)
            : page([{ id: other, authorId: id, text: "Local", version: 1 }]);
        });
        for (const [action] of steps) {
          switch (action) {
            case "load":
              await ui.press(es ? "ES" : "EN");
              await ui.press(t.unlock);
              expect(ui.button(t.signOut)).toBeDefined();
              break;
            case "save":
              await act(async () => {
                void ui.button(
                  es
                    ? "Guardar copia para usar sin conexión"
                    : "Save a copy for offline use",
                )!.onPress!();
              });
              expect(transport.read).toHaveBeenLastCalledWith(
                "/api/v1/appointments/mine",
              );
              expect(offline.capture).not.toHaveBeenCalled();
              break;
            case "deny":
              await act(async () =>
                own.resolve(v === "null" ? null : status(Number(v))),
              );
              expect(offline.purge).toHaveBeenCalledOnce();
              expect(ui.button(t.unlock)).toBeDefined();
              break;
            case "reject":
            case "recover":
            case "validate":
              await act(async () => {
                if (v === "network") own.reject(Error("offline"));
                else
                  own.resolve(
                    v === "500"
                      ? status(500)
                      : Response.json(
                          v === "invalid" ? {} : { calendarId, ownerId: id },
                        ),
                  );
              });
              if (action === "reject") {
                expect(saved).not.toHaveBeenCalled();
                expect(ui.contents()).toContain(
                  es
                    ? "La copia local no está disponible"
                    : "The local copy is unavailable",
                );
              } else if (action === "recover") {
                expect(check).not.toHaveBeenCalled();
                expect(ui.contents()).toContain(
                  es
                    ? "Ya hay una copia"
                    : "An encrypted copy is already saved",
                );
              } else {
                expect(check).toHaveBeenCalledTimes(2);
                expect(ui.contents()).toContain(
                  es ? "Copia cifrada guardada" : "Encrypted copy saved",
                );
                expect(saved).toHaveBeenCalledWith(
                  expect.objectContaining({
                    scope,
                    calendarId,
                    assignees: [other],
                  }),
                );
                const { items } = saved.mock.calls[0][0];
                expect(items).toContainEqual(
                  expect.objectContaining({
                    type: "DATE_ONLY",
                    title: "Civil",
                  }),
                );
                if (v === "stale" || v.endsWith("detail"))
                  expect(items).toHaveLength(1);
                else
                  expect(items).toContainEqual(
                    expect.objectContaining({
                      id: other,
                      ownComments: [
                        "comments",
                        "item",
                        "cursor",
                        "repeat",
                        "partial",
                      ].includes(v)
                        ? []
                        : [{ id: other, text: "Local", version: 1 }],
                      ownAssignments:
                        v === "assignment"
                          ? []
                          : [
                              {
                                id: other,
                                acknowledgment: es ? "pending" : "acknowledged",
                              },
                            ],
                      pendingOwnerRequests: [sessionId],
                    }),
                  );
              }
              break;
            default:
              throw Error(action);
          }
        }
      });
