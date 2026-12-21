import { mount } from "./coverage-mobile-controls";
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
import traces from "../../../docs/operacion/evidencias/I02/T-030c/queue.json";
const review = vi.hoisted(() => ({
  preview: vi.fn(),
  start: vi.fn(),
  confirm: vi.fn(),
}));
vi.mock("../src/offline/sync-approval", () => ({
  readApprovalPreview: review.preview,
  startOnlineApproval: review.start,
  confirmOnlineApproval: review.confirm,
}));
const payload = {
  title: "Original",
  reason: "Consulta",
  place: "Sala",
  priority: "NORMAL",
  visibility: "PRIVATE",
  startsAt: "2030-01-01T12:00:00Z",
  modality: "VIRTUAL",
  timeZone: "UTC",
};
const variants: Record<string, string[]> = {
  Removed: ["ok", "failed"],
  Resolved: [
    "edit",
    "cancel",
    "acknowledge",
    "completeAssignment",
    "prepareDelegation",
    "editComment",
    "createComment",
  ],
  Kept: ["ok", "blocked"],
  Failed: ["delete", "cancel", "prepareApproval", "unavailable"],
  Revoked: ["session", "owner", "403"],
  Synced: ["queued", "rejected"],
};
for (const es of [true, false])
  for (const [key, steps] of Object.entries(traces))
    for (const v of variants[key] ?? ["base"])
      it([es ? "es" : "en", key, v].join(" "), async () => {
        const { transport, offline } = fixture(),
          t = strings[es ? "es-MX" : "en-US"],
          pick = (a: string, b: string) => (es ? a : b);
        const entryId = "b".repeat(32),
          scope = { origin: apiOrigin, actorId: id, ownerId: id, sessionId };
        const action =
          key === "Failed"
            ? v === "unavailable"
              ? "cancel"
              : v
            : key === "Removed"
              ? "delete"
              : key === "Resolved"
                ? v
                : key === "Combined"
                  ? "edit"
                  : key === "Kept" || key === "Synced" || key === "Revoked"
                    ? "cancel"
                    : "prepareApproval";
        const state =
          ["Combined", "Resolved", "Kept"].includes(key) ||
          (key === "Failed" && v === "cancel")
            ? "conflict"
            : "queued";
        const entry = {
          ...scope,
          action,
          state,
          requestId: other,
          appointmentId: other,
          baseVersion: 1,
          requestKey: calendarId,
          commentVersion: 1,
          text: "Nuevo",
          baseText: { title: "Original", reason: "Consulta", place: "Sala" },
          payload: { ...payload, title: "Borrador" },
        };
        const coordinator = {
          list: vi.fn().mockResolvedValue([entryId]),
          get: vi.fn().mockResolvedValue(entry),
          syncPending: vi.fn().mockResolvedValue([]),
          stop: vi.fn(),
          discard: vi.fn(),
          inspectDeletion: vi.fn(),
          confirmDeletion: vi.fn(),
          inspectConflict: vi.fn(),
          resolveConflict: vi.fn(),
        };
        offline.open.mockResolvedValue([]);
        offline.queue.mockResolvedValue({
          coordinator,
          scope,
          calendarId,
          assignees: [],
        });
        mock.uuid.mockReturnValue(other);
        mock.validate.mockImplementation((_scope, _origin, api) => async () => {
          await api.loadCurrentSession();
          await api.read("/api/v1/appointments/mine");
          return v === "unavailable" ? null : scope;
        });
        transport.read.mockImplementation(async (path) =>
          path === "/api/v1/appointments/mine"
            ? v === "403"
              ? status(403)
              : Response.json({
                  ownerId: v === "owner" ? other : id,
                  calendarId,
                })
            : list(),
        );
        const ui = await mount(() => MobileApp({ apiOrigin }));
        await ui.press(es ? "ES" : "EN");
        const sync = pick("Reintentar sincronización", "Retry sync"),
          impact = pick(
            "Revisar impacto de eliminación",
            "Review deletion impact",
          ),
          inspect = pick("Revisar solicitud en línea", "Review request online"),
          conflict = pick("Revisar conflicto", "Review conflict"),
          code = pick("Código de aprobación", "Approval code"),
          confirm = pick("Confirmar aprobación", "Confirm approval");
        const unavailable = () =>
          expect(ui.contents()).toContain(
            pick(
              "No se pudo comprobar o guardar el cambio.",
              "Could not verify or save the change.",
            ),
          );
        for (const [event] of steps) {
          switch (event) {
            case "connect":
              await ui.press(t.unlock);
              expect(coordinator.syncPending).toHaveBeenCalledOnce();
              expect(ui.contents()).toContain(
                pick("Cambios sin conexión", "Offline changes"),
              );
              break;
            case "fail":
              await ui.press(
                v === "delete"
                  ? impact
                  : v === "cancel"
                    ? conflict
                    : v === "prepareApproval"
                      ? inspect
                      : sync,
              );
              unavailable();
              expect(coordinator.syncPending).toHaveBeenCalledOnce();
              break;
            case "revoked":
              if (v === "session")
                transport.loadCurrentSession.mockResolvedValueOnce({
                  status: "login",
                });
              await ui.press(sync);
              expect(offline.purge).toHaveBeenCalledOnce();
              expect(ui.button(t.signIn)).toBeDefined();
              break;
            case "sync":
              coordinator.syncPending.mockResolvedValueOnce([{ state: v }]);
              await ui.press(sync);
              expect(coordinator.syncPending).toHaveBeenCalledTimes(2);
              if (v === "rejected")
                expect(ui.contents()).toContain(
                  pick("El servidor rechazó", "The server rejected"),
                );
              break;
            case "deletion":
              coordinator.inspectDeletion.mockResolvedValueOnce({
                version: 2,
                title: "Actual",
                assignments: 3,
                impactToken: "a".repeat(64),
              });
              await ui.press(impact);
              expect(ui.contents()).toContain("Actual");
              expect(coordinator.confirmDeletion).not.toHaveBeenCalled();
              break;
            case "confirmDeletion":
              coordinator.confirmDeletion.mockResolvedValueOnce(v === "ok");
              await ui.press(
                pick(
                  "Confirmar y enviar eliminación",
                  "Confirm and send deletion",
                ),
              );
              expect(
                coordinator.confirmDeletion,
              ).toHaveBeenCalledExactlyOnceWith(entryId, {
                confirmed: true,
                version: 2,
                impactToken: "a".repeat(64),
                successorId: other.replaceAll("-", ""),
                requestKey: other,
              });
              expect(coordinator.syncPending).toHaveBeenCalledTimes(
                v === "ok" ? 2 : 1,
              );
              if (v === "failed") unavailable();
              break;
            case "inspect":
              review.preview.mockResolvedValueOnce([
                { field: "title", current: "Original", proposed: "Nuevo" },
              ]);
              await ui.press(inspect);
              expect(ui.contents()).toContain("Original");
              expect(ui.contents()).toContain("Nuevo");
              expect(review.start).not.toHaveBeenCalled();
              break;
            case "request":
              review.start.mockResolvedValueOnce(sessionId);
              await ui.press(pick("Solicitar código", "Request code"));
              expect(review.start).toHaveBeenCalledExactlyOnceWith(
                transport,
                entry,
                other,
              );
              expect(ui.button(confirm)?.disabled).toBe(true);
              break;
            case "invalid":
            case "send":
              review.confirm.mockResolvedValueOnce(
                event === "invalid" ? "invalid" : "uncertain",
              );
              await ui.change(code, "abcdef23");
              await ui.press(confirm);
              expect(review.confirm).toHaveBeenCalledExactlyOnceWith(
                transport,
                entry,
                { challengeId: sessionId, requestKey: other, code: "ABCDEF23" },
              );
              expect(coordinator.discard).not.toHaveBeenCalled();
              if (event === "invalid") expect(ui.field(code).value).toBe("");
              unavailable();
              break;
            case "retry":
              review.confirm.mockResolvedValueOnce("applied");
              coordinator.list.mockResolvedValueOnce([]);
              await ui.press(confirm);
              expect(review.confirm.mock.calls[1]).toEqual(
                review.confirm.mock.calls[0],
              );
              expect(coordinator.discard).toHaveBeenCalledExactlyOnceWith(
                entryId,
              );
              expect(ui.contents()).toContain(
                pick("El servidor confirmó", "The server confirmed"),
              );
              break;
            case "compare":
              coordinator.inspectConflict.mockResolvedValueOnce({
                version: 2,
                appointment: { ...payload, title: "Actual" },
                commentVersion: 2,
                comment: { text: "Comentario" },
              });
              await ui.press(conflict);
              expect(ui.contents()).toContain("Actual");
              expect(coordinator.resolveConflict).not.toHaveBeenCalled();
              break;
            case "select":
              await ui.press(
                pick("Usar valor del servidor", "Use server value"),
              );
              await ui.press(
                pick("Usar valor de mi borrador", "Use my draft value"),
              );
              expect(coordinator.resolveConflict).not.toHaveBeenCalled();
              break;
            case "combine":
            case "resolve":
              coordinator.resolveConflict.mockResolvedValueOnce("resolved");
              await ui.press(
                event === "combine"
                  ? pick(
                      "Proponer combinación seleccionada",
                      "Propose the selected combination",
                    )
                  : pick(
                      "Proponer mi cambio en la versión actual",
                      "Propose my change on the current version",
                    ),
              );
              expect(
                coordinator.resolveConflict,
              ).toHaveBeenCalledExactlyOnceWith(entryId, {
                kind: "reprepare",
                confirmed: true,
                successorId: other.replaceAll("-", ""),
                successor: expect.objectContaining({
                  state: "queued",
                  action,
                  baseVersion: 2,
                  requestKey: other,
                }),
              });
              expect(coordinator.syncPending).toHaveBeenCalledTimes(2);
              break;
            case "keep":
              coordinator.resolveConflict.mockResolvedValueOnce(
                v === "ok" ? "resolved" : "blocked",
              );
              await ui.press(
                pick("Conservar versión del servidor", "Keep server version"),
              );
              expect(
                coordinator.resolveConflict,
              ).toHaveBeenCalledExactlyOnceWith(entryId, {
                confirmed: true,
                kind: "keepServer",
              });
              expect(coordinator.syncPending).toHaveBeenCalledOnce();
              if (v === "blocked") unavailable();
              break;
            default:
              throw Error(event);
          }
        }
      });
