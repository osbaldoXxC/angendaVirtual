import { ConnectionPanel } from "../src/ConnectionPanel";
import { act } from "react";
import { test, expect, vi } from "vitest";
import { mount } from "./coverage-web-controls";
import { messages } from "../src/messages";
import { editorMessages } from "../src/editor-messages";
import { assignmentMessages } from "../src/assignment-messages";
import {
  getWithSession,
  post,
  getConditionalAppointment,
  listAppointments,
} from "../src/http";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/app.json";
import { AgendaApp } from "../src/AgendaApp";
import { AppointmentEditor } from "../src/AppointmentEditor";
import { AppointmentVisibilityButton } from "../src/AppointmentVisibilityButton";
import { CalendarViews } from "../src/CalendarViews";
import { NluConversation } from "../src/NluConversation";
import { AppointmentSearch } from "../src/AppointmentSearch";
import { DateRangeSearch } from "../src/DateRangeSearch";
import { Registration } from "../src/Registration";
import { SessionManager } from "../src/SessionManager";
import { ReminderPanel } from "../src/ReminderPanel";
import { ShareAppointment } from "../src/ShareAppointment";
import { AssignResponsible } from "../src/AssignResponsible";
import { PrivatizeAppointment } from "../src/PrivatizeAppointment";
import { Comments } from "../src/Comments";
import { Categories } from "../src/Categories";
import { AssignmentPanel } from "../src/AssignmentPanel";
import { WorkspaceNavigation } from "../src/WorkspaceNavigation";
import { HistoricalCorrection } from "../src/HistoricalCorrection";
import { DeletedAppointments } from "../src/DeletedAppointments";
vi.mock("../src/http", () => ({
  getWithSession: vi.fn(),
  post: vi.fn(),
  listAppointments: vi.fn(),
  getConditionalAppointment: vi.fn(),
}));
const read = vi.mocked(getWithSession),
  write = vi.mocked(post),
  detail = vi.mocked(getConditionalAppointment),
  list = vi.mocked(listAppointments);
const id = "00000000-0000-4000-8000-000000000001",
  etag = '"' + "a".repeat(64) + '"',
  date = "2026-01-01T12:00:00Z";
const item = {
  id,
  version: 1,
  title: "Example",
  startsAt: date,
  endsAt: null,
  visibility: "PRIVATE",
  reason: "Sample",
  place: "Room",
};
const page = { items: [item], calendarId: "calendar", nextCursor: "next" };
const session = { currentSessionId: "s" },
  challenge = { challengeId: "c", attemptToken: "demo" },
  email = "sample@example.invalid",
  password = "demo-only-value";
const blank = (status: number) => new Response(null, { status });
const errors = ["server", "network", "malformed"];
const panels = ["share", "assign", "private"];
for (const [scenario, steps] of Object.entries(traces)) {
  const variants: Record<string, string[]> = {
    Restored: errors,
    Rejected: errors,
    Resent: ["ok", "server", "network"],
    Wrong: ["network", "409", "400"],
    Loaded: errors,
    Out: ["ok", "server", "network"],
    Failed: ["401", "403", "404", ...errors, "date", "id", "version"],
    Cached: ["calendar", "search", "range", "unconditional", "list"],
    Closed: ["create", "complete", "edit", "cancel", "delete"],
    PanelClosed: [...panels, "reminders"],
    Committed: panels,
    Refreshed: ["categories", "assignment", "history"],
    Revoked: ["shared", "personal"],
  };
  for (const variant of variants[scenario] ?? ["normal"])
    test([scenario, variant].join(" "), async () => {
      const t = messages["es-MX"],
        e = editorMessages["es-MX"];
      const initial = steps[0][0];
      function error(
        mock: typeof read | typeof list | typeof write | typeof detail,
      ) {
        if (variant === "network") mock.mockRejectedValueOnce(Error("offline"));
        else
          mock.mockResolvedValueOnce(
            Response.json({}, { status: variant === "server" ? 503 : 200 }),
          );
      }
      read.mockResolvedValue(Response.json(session));
      list.mockImplementation(async () => Response.json(page));
      if (initial === "login") read.mockResolvedValueOnce(blank(401));
      if (initial === "offline") error(read);
      if (initial === "listFail") error(list);
      if (initial === "expire") list.mockResolvedValueOnce(blank(401));
      let installed = false;
      const ui = await mount(() => {
        if (!installed) {
          Object.defineProperty(document, "visibilityState", {
            value: "visible",
            writable: true,
          });
          installed = true;
        }
        return AgendaApp({
          nluTransport: vi.fn(),
          showPendingAgendaTools: true,
        });
      });
      const visibility = async (value: string) =>
        act(async () => {
          Object.assign(document, { visibilityState: value });
          document.dispatchEvent(new Event("visibilitychange"));
        });
      const expectReady = () =>
        expect(ui.child(CalendarViews)?.appointments).toMatchObject([{ id }]);
      const noData = () => {
        expect(ui.child(CalendarViews)).toBeUndefined();
        expect(ui.tags("article")).toHaveLength(0);
      };
      const panel = () =>
        variant === "share"
          ? ui.child(ShareAppointment)
          : variant === "assign"
            ? ui.child(AssignResponsible)
            : variant === "private"
              ? ui.child(PrivatizeAppointment)
              : ui.child(ReminderPanel);
      for (const [action] of steps) {
        switch (action) {
          case "offline":
            expect(ui.child(ConnectionPanel)?.locale).toBe("es-MX");
            noData();
            break;
          case "retry":
            await act(async () => ui.child(ConnectionPanel)!.retry());
            expectReady();
            break;
          case "manual":
            await act(async () => ui.child(ConnectionPanel)!.signIn());
            expect(ui.button(t.signIn)).toBeDefined();
            break;
          case "login":
            expect(ui.button(t.signIn)).toBeDefined();
            noData();
            break;
          case "register":
            await ui.press("Crear cuenta");
            expect(ui.child(Registration)).toBeDefined();
            break;
          case "returnLogin":
            await act(async () => ui.child(Registration)!.onBack());
            expect(ui.button(t.signIn)).toBeDefined();
            break;
          case "start":
          case "invalidLogin":
            await ui.change(t.email, email);
            await ui.change(t.password, password);
            if (action === "start")
              write.mockResolvedValueOnce(
                Response.json(challenge, { status: 202 }),
              );
            else if (variant === "malformed")
              write.mockResolvedValueOnce(Response.json({}, { status: 202 }));
            else error(write);
            await ui.submit();
            expect(write).toHaveBeenCalledWith("/api/v1/auth/login", {
              email,
              password,
            });
            if (action === "start") expect(ui.button(t.verify)).toBeDefined();
            else
              expect(ui.notice()).toContain(
                variant === "network"
                  ? t.offline
                  : variant === "malformed"
                    ? t.error
                    : t.invalid,
              );
            break;
          case "cancel":
            await ui.press(t.back);
            expect(ui.field(t.email).value).toBe("");
            break;
          case "resend":
            if (variant === "ok") write.mockResolvedValueOnce(blank(202));
            else error(write);
            await ui.press(t.resend);
            expect(write).toHaveBeenLastCalledWith(
              "/api/v1/auth/login/resend",
              { ...challenge, requestId: expect.any(String) },
            );
            expect(ui.notice()).toContain(
              variant === "ok"
                ? t.resent
                : variant === "network"
                  ? t.offline
                  : t.error,
            );
            break;
          case "invalidCode":
          case "select":
            await ui.change(t.code, "abcdefgh");
            if (action === "select")
              write.mockResolvedValueOnce(
                Response.json(
                  {
                    status: "selection-required",
                    sessions: [
                      { id: "old", deviceLabel: null, lastActivityAt: date },
                    ],
                  },
                  { status: 409 },
                ),
              );
            else if (variant === "network") error(write);
            else write.mockResolvedValueOnce(blank(Number(variant)));
            await ui.submit();
            noData();
            if (action === "select")
              expect(ui.button(t.continue)?.disabled).toBe(true);
            else
              expect(ui.notice()).toContain(
                variant === "network" ? t.offline : t.invalid,
              );
            break;
          case "verify":
            await ui.change(t.chooseSession, "old");
            write.mockResolvedValueOnce(blank(204));
            await ui.submit();
            expect(write).toHaveBeenLastCalledWith(
              "/api/v1/auth/login/verify",
              { ...challenge, code: "ABCDEFGH", selectedSessionId: "old" },
            );
            expectReady();
            break;
          case "listFail":
            expect(ui.notice()).toContain(t.listError);
            expect(ui.child(CalendarViews)?.appointments).toHaveLength(0);
            break;
          case "reload":
            await ui.press(t.continue);
            expectReady();
            break;
          case "expire":
            noData();
            expect(ui.notice()).toContain(t.sessionExpired);
            break;
          case "session":
            expectReady();
            expect(ui.child(CalendarViews)?.partial).toBe(true);
            break;
          case "more":
            list.mockResolvedValueOnce(
              Response.json({
                ...page,
                items: [
                  {
                    ...item,
                    id: "second",
                    cancelledAt: date,
                    completedAt: date,
                  },
                ],
                nextCursor: null,
              }),
            );
            await ui.press(t.loadMore);
            expect(list).toHaveBeenLastCalledWith("next");
            expect(ui.child(CalendarViews)?.appointments).toHaveLength(2);
            expect(ui.child(CalendarViews)?.partial).toBe(false);
            break;
          case "logout":
            if (variant === "ok") write.mockResolvedValueOnce(blank(204));
            else error(write);
            await ui.press(t.signOut);
            noData();
            expect(write).toHaveBeenCalledWith("/api/v1/auth/logout", {});
            expect(ui.notice()).toEqual(
              variant === "ok" ? [] : [t.signOutUnconfirmed],
            );
            break;
          case "hide":
            await visibility("hidden");
            expect(ui.notice()).toContain(t.checking);
            noData();
            break;
          case "visible":
            read.mockResolvedValueOnce(Response.json(session));
            await visibility("visible");
            expectReady();
            await ui.change(t.theme, "dark");
            await ui.change(t.language, "en-US");
            expect(ui.contents()).toContain(messages["en-US"].agenda);
            break;
          case "assistant":
            await ui.press("Abrir asistente");
            expect(ui.child(NluConversation)?.sessionKey).toBe("s");
            break;
          case "dismiss":
            await act(async () => ui.child(NluConversation)!.onClose());
            expect(ui.child(NluConversation)).toBeUndefined();
            break;
          case "invalidId":
            await ui.change(t.identifier, "bad");
            await ui.submit();
            expect(detail).not.toHaveBeenCalled();
            expect(ui.notice()).toContain(t.invalid);
            break;
          case "badDetail": {
            if (["401", "403", "404"].includes(variant))
              detail.mockResolvedValueOnce(blank(Number(variant)));
            else if (errors.includes(variant)) error(detail);
            else
              detail.mockResolvedValueOnce(
                Response.json({
                  ...item,
                  ...{
                    date: { startsAt: "bad" },
                    id: { id: "other" },
                    version: { version: null },
                  }[variant],
                }),
              );
            await ui.change(t.identifier, id);
            await ui.submit();
            expect(ui.tags("article")).toHaveLength(0);
            expect(ui.notice()).toContain(
              variant === "401"
                ? t.sessionExpired
                : ["403", "404"].includes(variant)
                  ? t.noAccess
                  : variant === "server"
                    ? t.error
                    : t.offline,
            );
            break;
          }
          case "open": {
            if (variant === "unconditional")
              detail.mockResolvedValueOnce(blank(304));
            detail.mockResolvedValueOnce(
              Response.json(
                {
                  ...item,
                  visibility:
                    variant === "private" || variant === "shared"
                      ? "SHARED"
                      : "PRIVATE",
                  ...(variant === "history"
                    ? { completedAt: date, endsAt: date }
                    : {}),
                  ...(variant === "range"
                    ? {
                        customModalityName: "Mode",
                        meetingLink: "https://example.invalid",
                        phoneNumber: "000",
                        address: "Room",
                      }
                    : {}),
                },
                { headers: { etag } },
              ),
            );
            if (variant === "calendar")
              await act(async () => ui.child(CalendarViews)!.onOpen(id));
            else if (variant === "search")
              await act(async () =>
                ui.child(AppointmentSearch)!.onOpenTimed(id),
              );
            else if (variant === "range")
              await act(async () => ui.child(DateRangeSearch)!.onOpenTimed(id));
            else if (variant === "list")
              await act(async () =>
                ui
                  .tags("button")
                  .find(
                    (b) =>
                      Array.isArray(b.children) && b.children[0] === "Example",
                  )!.onClick!(),
              );
            else {
              await ui.change(t.identifier, id);
              await ui.submit();
            }
            expect(ui.child(Comments)?.appointmentId).toBe(id);
            expect(ui.tags("article")).toHaveLength(1);
            break;
          }
          case "revalidate":
          case "mismatch":
            detail.mockResolvedValueOnce(
              new Response(null, {
                status: 304,
                headers: { etag: action === "mismatch" ? '"other"' : etag },
              }),
            );
            await ui.submit();
            expect(detail).toHaveBeenLastCalledWith(
              "/api/v1/appointments/" + id,
              etag,
            );
            if (action === "mismatch") {
              expect(ui.notice()).toContain(t.offline);
              expect(ui.tags("article")).toHaveLength(0);
            } else expect(ui.child(Comments)?.appointmentId).toBe(id);
            break;
          case "scopeLost":
            await act(async () => ui.child(Comments)!.onScopeLost());
            expect(ui.field(t.identifier).value).toBe("");
            expect(ui.notice()).toContain(t.noAccess);
            expect(ui.tags("article")).toHaveLength(0);
            break;
          case "edit": {
            const mode = variant === "normal" ? "edit" : variant;
            const trigger = {
              isConnected: true,
              disabled: false,
              closest: () => null,
              focus: vi.fn(),
            };
            const button = ui.button(
              e[mode as "edit" | "create" | "complete" | "cancel" | "delete"],
            )!;
            expect(button.disabled).not.toBe(true);
            await act(async () =>
              Reflect.apply(button.onClick!, null, [
                { currentTarget: trigger },
              ]),
            );
            expect(ui.child(AppointmentEditor)?.mode).toBe(mode);
            expect(ui.child(CalendarViews)?.disabled).toBe(true);
            break;
          }
          case "closeEditor":
            await act(async () => ui.child(AppointmentEditor)!.onClose());
            expect(ui.child(AppointmentEditor)).toBeUndefined();
            break;
          case "changed":
            await act(async () => ui.child(AppointmentEditor)!.onChanged());
            expect(list).toHaveBeenCalledTimes(2);
            expect(ui.tags("article")).toHaveLength(0);
            break;
          case "panel":
            if (variant === "private" || variant === "share") {
              const control = ui.child(AppointmentVisibilityButton);
              expect(control?.disabled).toBe(false);
              expect(control?.shared).toBe(variant === "private");
              await act(async () => control!.onClick());
            } else {
              await ui.press(
                variant === "assign"
                  ? assignmentMessages["es-MX"].assign
                  : "Recordatorios",
              );
            }
            expect(panel()?.appointmentId).toBe(id);
            expect(ui.child(CalendarViews)?.disabled).toBe(true);
            break;
          case "closePanel":
            await act(async () => panel()!.onClose());
            expect(panel()).toBeUndefined();
            expect(ui.child(CalendarViews)?.disabled).toBe(false);
            break;
          case "completePanel": {
            const visibilityChanged =
              variant === "share" || variant === "private";
            if (visibilityChanged)
              detail.mockResolvedValueOnce(
                Response.json({
                  ...item,
                  version: 2,
                  visibility: variant === "share" ? "SHARED" : "PRIVATE",
                }),
              );
            await act(async () => {
              const p = panel()!;
              if ("onChanged" in p) p.onChanged();
            });
            expect(list).toHaveBeenCalledTimes(2);
            if (visibilityChanged) {
              expect(detail).toHaveBeenLastCalledWith(
                "/api/v1/appointments/" + id,
                etag,
              );
              expect(ui.child(AppointmentVisibilityButton)?.shared).toBe(
                variant === "share",
              );
            } else expect(ui.tags("article")).toHaveLength(0);
            break;
          }
          case "restoreDeleted":
            await act(async () => ui.child(DeletedAppointments)!.onChanged());
            expect(list).toHaveBeenCalledTimes(2);
            expect(ui.tags("article")).toHaveLength(1);
            break;
          case "refreshChild":
            if (variant === "assignment") {
              expect(ui.child(AssignmentPanel)).toBeUndefined();
              await act(async () =>
                ui.child(WorkspaceNavigation)!.go("requests"),
              );
              expect(ui.child(WorkspaceNavigation)!.page).toBe("requests");
            }
            await act(async () => {
              if (variant === "history")
                ui.child(HistoricalCorrection)!.onChanged();
              else if (variant === "categories")
                ui.child(Categories)!.onChanged();
              else ui.child(AssignmentPanel)!.onChanged();
            });
            expect(list).toHaveBeenCalledTimes(2);
            expect(ui.tags("article")).toHaveLength(0);
            break;
          case "expireChild":
            await act(async () => ui.child(CalendarViews)!.onUnauthorized());
            noData();
            expect(ui.notice()).toContain(t.sessionExpired);
            break;
          case "revoke":
            await act(async () => ui.child(SessionManager)!.onRevocation!());
            detail.mockResolvedValueOnce(blank(403));
            await ui.submit();
            expect(detail).toHaveBeenLastCalledWith(
              "/api/v1/appointments/" + id,
              undefined,
            );
            expect(ui.notice()).toContain(t.noAccess);
            break;
          default:
            throw Error(action);
        }
      }
    });
}
