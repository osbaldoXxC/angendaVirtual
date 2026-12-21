import { act, mount } from "./coverage-mobile-controls";
import { afterEach, it, vi, expect } from "vitest";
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
import traces from "../../../docs/operacion/evidencias/I02/T-030c/local.json";
afterEach(() => vi.useRealTimers());
const record = {
  title: "Cita local",
  reason: "Control",
  place: "Sala",
  timeZone: "UTC",
  modality: "VIRTUAL",
  priority: "NORMAL",
  visibility: "PRIVATE",
  startsAt: "2030-01-02T08:00:00Z",
};
const item = {
  id,
  title: record.title,
  type: "TIMED",
  starts: record.startsAt,
  version: 2,
  draftBase: record,
  ownComments: [{ id: other, text: "Hola", version: 3 }],
  ownAssignments: [
    { id: other, acknowledgment: "pending" },
    { id: sessionId, acknowledgment: "acknowledged" },
  ],
  pendingOwnerRequests: [other],
};
const variants: Record<string, string[]> = {
  Hidden: [
    "cancel",
    "delete",
    "edit",
    "create",
    "phone",
    "virtual",
    "createComment",
    "editComment",
    "acknowledge",
    "completeAssignment",
    "prepareDelegation",
    "prepareApproval",
  ],
  Locked: ["missing", "unverified"],
  Invalid: ["edit", "create"],
  Failed: ["rejected", "error"],
  Expired: ["timeout", "revoked"],
};
for (const es of [true, false])
  for (const [key, steps] of Object.entries(traces))
    for (const v of variants[key] ?? ["cancel"])
      it([es ? "es" : "en", key, v].join(" "), async () => {
        vi.useFakeTimers({
          toFake: [
            "setTimeout",
            "clearTimeout",
            "setInterval",
            "clearInterval",
          ],
        });
        const fetcher = vi.fn().mockResolvedValue(status(503));
        vi.stubGlobal("fetch", fetcher);
        const { transport, offline } = fixture();
        transport.loadCurrentSession.mockResolvedValueOnce({
          status: "offline",
        });
        const coordinator = {
          list: vi.fn().mockResolvedValue([]),
          get: vi.fn(),
          put: vi.fn(),
          stop: vi.fn(),
        };
        const queue = {
          scope: { origin: apiOrigin, actorId: id, ownerId: id, sessionId },
          coordinator,
          calendarId,
          assignees: [other],
        };
        offline.queue.mockResolvedValue(queue);
        offline.open.mockResolvedValue(
          v === "missing"
            ? null
            : [
                item,
                {
                  id: other,
                  type: "DATE_ONLY",
                  title: "Civil",
                  starts: "2030-01-02",
                },
              ],
        );
        mock.uuid.mockReturnValue(other);
        const t = strings[es ? "es-MX" : "en-US"],
          pick = (a: string, b: string) => (es ? a : b);
        const ui = await mount(() => MobileApp({ apiOrigin }));
        await ui.press(es ? "ES" : "EN");
        const open = pick("Abrir copia local", "Open local copy"),
          mode =
            key === "Failed"
              ? "cancel"
              : v === "phone" || v === "virtual"
                ? "create"
                : v;
        const choices: Record<string, string> = {
          cancel: pick("Preparar cancelación", "Prepare cancellation"),
          delete: pick("Preparar eliminación", "Prepare deletion"),
          edit: pick("Preparar edición", "Prepare edit"),
          create: pick("Preparar cita privada", "Prepare private appointment"),
          createComment: pick("Preparar comentario", "Prepare comment"),
          editComment: pick(
            "Preparar edición del comentario",
            "Prepare comment edit",
          ),
          acknowledge: pick("Preparar acuse", "Prepare acknowledgment"),
          completeAssignment: pick(
            "Preparar encargo realizado",
            "Prepare assignment completion",
          ),
          prepareDelegation: pick("Preparar delegación", "Prepare delegation"),
          prepareApproval: pick("Preparar aprobación", "Prepare approval"),
        };
        const save =
          mode === "cancel"
            ? pick("Guardar cancelación pendiente", "Save pending cancellation")
            : mode.endsWith("Comment")
              ? pick("Guardar comentario pendiente", "Save pending comment")
              : pick("Guardar borrador pendiente", "Save pending draft");
        for (const [action] of steps) {
          switch (action) {
            case "offline":
              await ui.press(t.unlock);
              expect(ui.button(open)).toBeDefined();
              expect(ui.contents()).not.toContain(item.title);
              break;
            case "deny":
              if (v === "unverified")
                offline.checkLease.mockResolvedValueOnce({
                  state: "unverifiable",
                });
              await ui.press(open);
              expect(ui.contents()).not.toContain(item.title);
              expect(ui.button(t.unlock)).toBeDefined();
              break;
            case "open":
              await ui.press(open);
              expect(ui.contents()).toContain(item.title);
              expect(ui.contents()).toContain(
                pick("La copia vence en 1 h", "This copy expires in 1 h"),
              );
              expect(transport.write).not.toHaveBeenCalled();
              break;
            case "expiry":
              offline.checkLease.mockResolvedValueOnce({
                state: v === "timeout" ? "expired" : "unverifiable",
              });
              await act(async () => {
                await vi.advanceTimersByTimeAsync(50001);
              });
              expect(ui.contents()).not.toContain(item.title);
              expect(offline.lock).toHaveBeenCalled();
              expect(fetcher).toHaveBeenCalledWith(
                apiOrigin + "/api/v1/auth/sessions",
                expect.objectContaining({
                  method: "HEAD",
                  credentials: "omit",
                }),
              );
              break;
            case "select":
              await ui.press(choices[mode]);
              expect(ui.button(save)).toBeDefined();
              expect(coordinator.put).not.toHaveBeenCalled();
              break;
            case "cancel":
              await ui.press(t.back);
              expect(ui.button(save)).toBeUndefined();
              expect(coordinator.put).not.toHaveBeenCalled();
              break;
            case "invalid":
              await ui.press(save);
              expect(coordinator.put).not.toHaveBeenCalled();
              expect(ui.notice()).toContain(
                pick(
                  "No se pudo comprobar o guardar el cambio.",
                  "Could not verify or save the change.",
                ),
              );
              break;
            case "fill":
              if (mode === "create" || mode === "edit")
                await ui.change(pick("Título", "Title"), "Nueva");
              if (mode === "create") {
                await ui.change(pick("Motivo", "Reason"), record.reason);
                await ui.change(pick("Lugar", "Place"), record.place);
                await ui.change(
                  pick("Inicio con zona horaria", "Start with time zone"),
                  record.startsAt,
                );
                await ui.press(
                  v === "phone"
                    ? pick("Teléfono", "Phone")
                    : v === "virtual"
                      ? "Virtual"
                      : pick("Presencial", "In person"),
                );
                if (v === "create")
                  await ui.change(pick("Dirección", "Address"), "Centro");
              }
              if (mode.endsWith("Comment"))
                await ui.change(
                  pick("Comentario local", "Local comment"),
                  " Actualizado ",
                );
              if (mode === "prepareDelegation") await ui.press(other);
              expect(ui.button(save)?.disabled).toBe(false);
              break;
            case "failed":
              if (v === "error")
                coordinator.put.mockRejectedValueOnce(Error("storage"));
              else coordinator.put.mockResolvedValueOnce(false);
              await ui.press(save);
              expect(ui.button(save)).toBeDefined();
              expect(ui.notice()).toContain(
                pick(
                  "No se pudo comprobar o guardar el cambio.",
                  "Could not verify or save the change.",
                ),
              );
              break;
            case "save": {
              const expected = {
                format: 1,
                actorId: id,
                ownerId: id,
                sessionId,
                requestKey: other,
                state: "queued",
                action: mode,
                ...(mode === "create"
                  ? { calendarId }
                  : { appointmentId: id, baseVersion: 2 }),
                ...(mode.endsWith("Comment") ? { text: "Actualizado" } : {}),
                ...(mode === "editComment"
                  ? { commentId: other, commentVersion: 3 }
                  : {}),
                ...(mode === "prepareApproval" ? { requestId: other } : {}),
                ...(mode === "prepareDelegation" ? { assigneeId: other } : {}),
                ...(mode === "acknowledge" || mode === "completeAssignment"
                  ? { assignmentId: mode === "acknowledge" ? other : sessionId }
                  : {}),
              };
              const localId = other.replaceAll("-", "");
              coordinator.put.mockResolvedValueOnce(true);
              coordinator.list.mockResolvedValueOnce([localId]);
              coordinator.get.mockResolvedValueOnce(expected);
              await ui.press(save);
              expect(coordinator.put).toHaveBeenCalledExactlyOnceWith(
                localId,
                expect.objectContaining(expected),
              );
              if (mode === "create" || mode === "edit")
                expect(coordinator.put.mock.calls[0][1].payload.title).toBe(
                  "Nueva",
                );
              expect(ui.contents()).toContain(
                pick("Pendiente de sincronizar", "Waiting to sync"),
              );
              expect(transport.write).not.toHaveBeenCalled();
              break;
            }
            case "leave":
              await ui.press(t.unlock);
              expect(ui.contents()).not.toContain(record.title);
              expect(ui.contents()).toContain(t.locked);
              expect(coordinator.stop).toHaveBeenCalled();
              break;
            default:
              throw Error(action);
          }
        }
      });
