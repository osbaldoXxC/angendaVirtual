import { designTokens } from "../src/theme-tokens";
import { images } from "../src/brand-assets";
import { act, mount, text } from "./coverage-mobile-controls";
import { it, vi, expect } from "vitest";
import { Children, isValidElement } from "react";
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
import traces from "../../../docs/operacion/evidencias/I02/T-030c/agenda.json";
import { editorStrings } from "../src/editor-strings";
import { assignmentMessages } from "../src/assignment-messages";
import { CalendarViews } from "../src/CalendarViews";
import { AppointmentSearch } from "../src/AppointmentSearch";
import { DateRangeSearch } from "../src/DateRangeSearch";
import { CustomModalities } from "../src/CustomModalities";
import { Categories } from "../src/Categories";
import { CivilAppointments } from "../src/CivilAppointments";
import { NotificationInbox } from "../src/NotificationInbox";
import { PushConsent } from "../src/PushConsent";
import { ReminderPreferences } from "../src/ReminderPreferences";
import { Collaboration } from "../src/Collaboration";
import { RecoveryCodes } from "../src/RecoveryCodes";
import { SessionManager } from "../src/SessionManager";
import { Availability } from "../src/Availability";
import { SharedAgenda } from "../src/SharedAgenda";
import { AssignmentPanel } from "../src/AssignmentPanel";
import { DeletedAppointments } from "../src/DeletedAppointments";
import { Comments } from "../src/Comments";
import { AppointmentRevisions } from "../src/AppointmentRevisions";
import { AppointmentEditor } from "../src/AppointmentEditor";
import { HistoricalCorrection } from "../src/HistoricalCorrection";
import { ShareAppointment } from "../src/ShareAppointment";
import { PrivatizeAppointment } from "../src/PrivatizeAppointment";
import { AssignResponsible } from "../src/AssignResponsible";
import { ReminderPanel } from "../src/ReminderPanel";
const record = {
  id,
  title: "Consulta",
  reason: "Revisión",
  place: "Sala",
  startsAt: "2030-01-02T12:00:00Z",
  endsAt: null,
  version: 2,
  visibility: "PRIVATE",
  meetingLink: "https://example.test/meeting",
};
const variants: Record<string, string[]> = {
  Empty: ["server", "shape", "cursor", "items", "network"],
  Paged: ["cancelled", "completed"],
  Error: ["404", "503", "id", "date", "title", "version", "network", "401"],
  History: ["cancelled", "completed"],
  Closed: [
    "create",
    "edit",
    "cancel",
    "complete",
    "delete",
    "reminder",
    "share",
    "private",
    "assign",
  ],
  Changed: ["edit", "share", "private", "assign"],
  Refreshed: ["Categories", "AssignmentPanel", "Comments"],
  Locked: [
    "CalendarViews",
    "AppointmentSearch",
    "DateRangeSearch",
    "CustomModalities",
    "Categories",
    "CivilAppointments",
    "NotificationInbox",
    "PushConsent",
    "ReminderPreferences",
    "Collaboration",
    "RecoveryCodes",
    "SessionManager",
    "Availability",
    "SharedAgenda",
    "AssignmentPanel",
    "DeletedAppointments",
    "Comments",
    "AppointmentRevisions",
  ],
};
for (const locale of ["es-MX", "en-US"] as const)
  for (const [key, steps] of Object.entries(traces))
    for (const v of variants[key] ?? ["default"])
      it([locale, key, v].join(" "), async () => {
        const es = locale === "es-MX",
          t = strings[locale],
          e = editorStrings[locale],
          { transport, offline } = fixture();
        const ui = await mount(() => MobileApp({ apiOrigin }));
        await ui.press(es ? "ES" : "EN");
        const page = Promise.withResolvers<Response>(),
          detail = Promise.withResolvers<Response>();
        const panels = () => ({
          reminder: ui.child(ReminderPanel),
          private: ui.child(PrivatizeAppointment),
          share: ui.child(ShareAppointment),
          assign: ui.child(AssignResponsible),
        });
        const panel = () =>
          panels()[v as keyof ReturnType<typeof panels>] ??
          ui.child(AppointmentEditor);
        for (const [action] of steps) {
          switch (action) {
            case "resume":
              transport.read.mockReturnValueOnce(page.promise);
              await ui.press(t.unlock);
              expect(ui.notice()).toContain(t.loadingList);
              break;
            case "fail":
              await act(async () => {
                if (v === "network") page.reject(Error("offline"));
                else
                  page.resolve(
                    v === "server"
                      ? status(503)
                      : Response.json({
                          items: [],
                          calendarId,
                          nextCursor: null,
                          ...(v === "items"
                            ? { items: null }
                            : v === "cursor"
                              ? { nextCursor: 1 }
                              : { calendarId: 1 }),
                        }),
                  );
              });
              expect(ui.notice()).toContain(t.listError);
              break;
            case "retry":
              await ui.press(t.continue);
              expect(ui.contents()).toContain(t.noAppointments);
              expect(transport.read).toHaveBeenCalledTimes(2);
              break;
            case "receive":
              await act(async () =>
                page.resolve(
                  Response.json({
                    items: [record],
                    calendarId,
                    nextCursor: "cursor",
                  }),
                ),
              );
              expect(ui.child(CalendarViews)?.appointments).toEqual([record]);
              expect(ui.button(t.loadMore)).toBeDefined();
              break;
            case "more":
              transport.read.mockResolvedValueOnce(
                Response.json({
                  calendarId,
                  items: [
                    {
                      ...record,
                      id: other,
                      title: "Control",
                      [v + "At"]: record.startsAt,
                    },
                  ],
                  nextCursor: null,
                }),
              );
              await ui.press(t.loadMore);
              expect(transport.read).toHaveBeenLastCalledWith(
                "/api/v1/appointments/list",
                { limit: 25, cursor: "cursor" },
              );
              expect(ui.child(CalendarViews)?.appointments).toHaveLength(2);
              expect(ui.contents()).toContain(
                v === "completed" ? t.completed : t.cancelled,
              );
              expect(ui.button(t.loadMore)).toBeUndefined();
              break;
            case "open":
              transport.read.mockReturnValueOnce(detail.promise);
              if (v === "edit")
                await act(async () => ui.child(CalendarViews)!.onOpen(id));
              else if (v === "assign")
                await act(async () =>
                  ui.child(AppointmentSearch)!.onOpenTimed(id),
                );
              else if (v === "private")
                await act(async () =>
                  ui.child(DateRangeSearch)!.onOpenTimed(id),
                );
              else if (es)
                await ui.press(
                  text(
                    ui
                      .buttons()
                      .find((b) => text(b.children).startsWith("Consulta ·"))!
                      .children,
                  ),
                );
              else {
                await ui.change(t.id, id);
                await ui.press(t.search);
              }
              expect(transport.read).toHaveBeenLastCalledWith(
                "/api/v1/appointments/" + id,
              );
              expect(ui.button(t.search)?.disabled).toBe(true);
              break;
            case "absent":
              await act(async () => {
                if (v === "network") detail.reject(Error("offline"));
                else
                  detail.resolve(
                    /^\d+$/.test(v)
                      ? status(Number(v))
                      : Response.json({
                          ...record,
                          ...(v === "date"
                            ? { startsAt: "bad" }
                            : v === "title"
                              ? { title: 1 }
                              : v === "id"
                                ? { id: other }
                                : { version: 1.2 }),
                        }),
                  );
              });
              expect(ui.child(Comments)).toBeUndefined();
              if (v === "401") expect(ui.button(t.unlock)).toBeDefined();
              else
                expect(ui.notice()).toContain(
                  v === "404" ? t.notFound : v === "503" ? t.error : t.offline,
                );
              break;
            case "history":
              await act(async () =>
                detail.resolve(
                  Response.json({ ...record, [v + "At"]: record.startsAt }),
                ),
              );
              expect(ui.button(e.edit)).toBeUndefined();
              expect(!!ui.child(HistoricalCorrection)).toBe(v === "completed");
              if (v === "completed") {
                await act(async () =>
                  ui.child(HistoricalCorrection)!.onChanged(),
                );
                expect(ui.child(HistoricalCorrection)).toBeUndefined();
              }
              break;
            case "found":
              await act(async () =>
                detail.resolve(
                  Response.json({
                    ...record,
                    visibility: v === "private" ? "SHARED" : "PRIVATE",
                  }),
                ),
              );
              expect(ui.child(Comments)?.appointmentVersion).toBe(2);
              expect(ui.contents()).toContain(record.meetingLink);
              break;
            case "panel": {
              const labels = {
                reminder: es ? "Recordatorios" : "Reminders",
                share: es ? "Compartir cita" : "Share appointment",
                private: es ? "Hacer privada" : "Make private",
                assign: assignmentMessages[locale].assign,
                create: e.create,
                edit: e.edit,
                cancel: e.cancel,
                delete: e.delete,
                complete: e.complete,
              };
              if (
                [
                  "share",
                  "private",
                  "assign",
                  "cancel",
                  "delete",
                  "complete",
                ].includes(v)
              ) {
                expect(
                  ui.button(labels[v as keyof typeof labels]),
                ).toBeUndefined();
                await ui.press(es ? "Más acciones" : "More actions");
              }
              await ui.press(labels[v as keyof typeof labels]);
              if (v === "create") await ui.press(es ? "Con hora" : "Timed");
              expect(panel()).toBeDefined();
              expect(ui.button(t.search)?.disabled).toBe(true);
              break;
            }
            case "close":
              await act(async () => panel()!.onClose());
              expect(panel()).toBeUndefined();
              expect(ui.button(t.search)?.disabled).toBe(false);
              break;
            case "changed": {
              const control = panel()!;
              if (!("onChanged" in control)) throw Error(v);
              await act(async () => control.onChanged());
              expect(ui.child(Comments)).toBeUndefined();
              expect(transport.read).toHaveBeenCalledTimes(3);
              break;
            }
            case "refresh":
              await act(async () => {
                if (v === "Comments") ui.child(Comments)!.onScopeLost();
                else if (v === "AssignmentPanel")
                  ui.child(AssignmentPanel)!.onChanged();
                else ui.child(Categories)!.onChanged();
              });
              expect(ui.child(Comments)).toBeUndefined();
              break;
            case "revoke": {
              const targets = {
                CalendarViews: ui.child(CalendarViews),
                AppointmentSearch: ui.child(AppointmentSearch),
                DateRangeSearch: ui.child(DateRangeSearch),
                CustomModalities: ui.child(CustomModalities),
                Categories: ui.child(Categories),
                CivilAppointments: ui.child(CivilAppointments),
                NotificationInbox: ui.child(NotificationInbox),
                PushConsent: ui.child(PushConsent),
                ReminderPreferences: ui.child(ReminderPreferences),
                Collaboration: ui.child(Collaboration),
                RecoveryCodes: ui.child(RecoveryCodes),
                SessionManager: ui.child(SessionManager),
                Availability: ui.child(Availability),
                SharedAgenda: ui.child(SharedAgenda),
                AssignmentPanel: ui.child(AssignmentPanel),
                DeletedAppointments: ui.child(DeletedAppointments),
                Comments: ui.child(Comments),
                AppointmentRevisions: ui.child(AppointmentRevisions),
              };
              await act(async () =>
                targets[v as keyof typeof targets]!.onUnauthorized(),
              );
              expect(offline.purge).toHaveBeenCalledOnce();
              expect(ui.child(Comments)).toBeUndefined();
              expect(ui.contents()).not.toContain(record.title);
              expect(ui.button(t.unlock)).toBeDefined();
              break;
            }
            default:
              throw Error(action);
          }
        }
      });

it("opens the five authenticated destinations without replacing the session", async () => {
  const { transport } = fixture();
  const ui = await mount(() => MobileApp({ apiOrigin }));
  expect(
    ui.tags("Pressable").filter((node) => node.accessibilityRole === "tab"),
  ).toHaveLength(0);
  await ui.press(strings["es-MX"].unlock);
  const tabs = () =>
    Children.toArray(
      ui
        .tags("View")
        .find((node) => node.accessibilityLabel === "Navegación principal")
        ?.children,
    ).flatMap((node) =>
      isValidElement<{
        accessibilityLabel?: string;
        accessibilityState?: { selected?: boolean };
      }>(node)
        ? [node.props]
        : [],
    );
  expect(tabs().map((tab) => tab.accessibilityLabel)).toEqual([
    "Agenda",
    "Equipo",
    "Avisos",
    "Ari",
    "Configuración",
  ]);
  for (const label of ["Configuración", "Equipo", "Avisos", "Ari", "Agenda"]) {
    await ui.press(label);
    expect(
      tabs()
        .filter((tab) => tab.accessibilityState?.selected)
        .map((tab) => tab.accessibilityLabel),
    ).toEqual([label]);
  }
  expect(transport.loadCurrentSession).toHaveBeenCalledTimes(1);
  expect(transport.signOut).not.toHaveBeenCalled();
  expect(transport.write).not.toHaveBeenCalled();
});

it.each([
  ["Solo fecha", "DATE_ONLY"],
  ["Todo el día", "ALL_DAY"],
] as const)(
  "opens the existing civil editor from Nueva cita for %s",
  async (label, kind) => {
    const { transport } = fixture();
    const ui = await mount(() => MobileApp({ apiOrigin }));
    await ui.press(strings["es-MX"].unlock);
    await ui.press("＋ Cita");
    await ui.press(label);
    const controls = ui.child(CivilAppointments);
    expect(controls?.createOnly).toBe(kind);
    expect(controls?.calendarId).toBe(calendarId);
    expect(controls?.session).toBe(transport);
    expect(transport.write).not.toHaveBeenCalled();
    await act(async () => controls?.onClose?.());
    expect(ui.child(CivilAppointments)?.createOnly).toBeUndefined();
  },
);

it("changes appearance without replacing the session or leaving settings", async () => {
  const { transport } = fixture();
  const ui = await mount(() => MobileApp({ apiOrigin }), "dark");
  const surface = () => ui.tags("SafeAreaView")[0]?.style;
  expect(ui.tags("Image")[0]).toMatchObject({ source: images.mark });
  expect(designTokens.color.claro.canvas).not.toBe(
    designTokens.color.oscuro.canvas,
  );
  expect(surface()).toMatchObject({
    backgroundColor: designTokens.color.oscuro.canvas,
  });
  await ui.press(strings["es-MX"].unlock);
  await ui.press("Configuración");
  await ui.press("Claro");
  expect(surface()).toMatchObject({
    backgroundColor: designTokens.color.claro.canvas,
  });
  await ui.press("Oscuro");
  expect(surface()).toMatchObject({
    backgroundColor: designTokens.color.oscuro.canvas,
  });
  await ui.press("Sistema");
  expect(surface()).toMatchObject({
    backgroundColor: designTokens.color.oscuro.canvas,
  });
  expect(transport.loadCurrentSession).toHaveBeenCalledTimes(1);
  expect(transport.write).not.toHaveBeenCalled();
});

it("restores the stored appearance before entering the agenda", async () => {
  fixture();
  const store = {
    read: vi.fn().mockResolvedValue("dark"),
    write: vi.fn().mockResolvedValue(undefined),
  };
  const ui = await mount(() => MobileApp({ apiOrigin }), "light", store);
  expect(ui.tags("SafeAreaView")[0]?.style).toMatchObject({
    backgroundColor: designTokens.color.oscuro.canvas,
  });
  expect(store.read).toHaveBeenCalledTimes(1);
  expect(store.write).not.toHaveBeenCalled();
});

it("keeps a newly chosen theme when the previous stored preference arrives late", async () => {
  fixture();
  const load = Promise.withResolvers<string | null>();
  const store = {
    read: vi.fn(() => load.promise),
    write: vi.fn().mockResolvedValue(undefined),
  };
  const ui = await mount(() => MobileApp({ apiOrigin }), "light", store);
  await ui.press(strings["es-MX"].unlock);
  await ui.press("Configuración");
  await ui.press("Oscuro");
  await act(async () => load.resolve("light"));
  expect(ui.tags("SafeAreaView")[0]?.style).toMatchObject({
    backgroundColor: designTokens.color.oscuro.canvas,
  });
  expect(store.write).toHaveBeenCalledExactlyOnceWith("dark");
});
