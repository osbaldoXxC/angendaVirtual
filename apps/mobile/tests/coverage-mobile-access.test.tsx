import { connectionMessages } from "../../../config/connection-messages";
import { act, mount, background } from "./coverage-mobile-controls";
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
  calendarId = "22222222-2222-4222-8222-222222222222";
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
import { Registration } from "../src/Registration";
import traces from "../../../docs/operacion/evidencias/I02/T-030c/access.json";
const variants: Record<string, string[]> = {
  Locked: ["config", "biometric", "offline", "session"],
  Returned: ["onBack", "onComplete", "onInterrupted"],
  Failed: ["response", "shape", "offline"],
  Invalid: ["code", "back"],
  Error: ["response", "shape", "offline"],
  Agenda: ["named", "unnamed"],
  Closed: ["confirmed", "uncertain"],
  Recovered: ["signout", "vault"],
};
for (const locale of ["en-US", "es-MX"] as const)
  for (const [key, steps] of Object.entries(traces))
    for (const v of variants[key] ?? ["default"])
      it([locale, key, v].join(" "), async () => {
        const t = strings[locale],
          { transport, offline } = fixture();
        const device = Promise.withResolvers<{ success: boolean }>(),
          started = Promise.withResolvers<Response>(),
          verified = Promise.withResolvers<Response>(),
          purged = Promise.withResolvers<boolean>();
        if (v === "config")
          mock.session.mockImplementationOnce(() => {
            throw Error("config");
          });
        mock.device.mockReturnValueOnce(device.promise);
        const ui = await mount(() => MobileApp({ apiOrigin }));
        await ui.press(locale === "es-MX" ? "ES" : "EN");
        const challenge = {
            challengeId: "challenge",
            attemptToken: "synthetic",
          },
          code = "ABCDEFGH";
        const valid = () => expect(ui.button(t.signOut)).toBeDefined();
        for (const [action] of steps) {
          switch (action) {
            case "unlock":
              expect(ui.contents()).toContain(t.locked);
              await act(async () => {
                void ui.button(t.unlock)!.onPress!();
              });
              if (v !== "config") {
                expect(mock.device).toHaveBeenCalledExactlyOnceWith({
                  disableDeviceFallback: false,
                });
                expect(ui.button(t.unlock)?.disabled).toBe(true);
              }
              break;
            case "fail":
              if (v === "session")
                transport.loadCurrentSession.mockResolvedValueOnce({
                  status: "offline",
                });
              await act(async () => {
                if (v === "offline") device.reject(Error("offline"));
                else device.resolve({ success: v !== "biometric" });
              });
              expect(ui.notice()).toContain(
                v === "config"
                  ? t.config
                  : v === "biometric"
                    ? t.unlockFailed
                    : connectionMessages[locale].detail,
              );
              expect(ui.button(t.signOut)).toBeUndefined();
              break;
            case "login":
              transport.resumeAfterDeviceAuthentication.mockResolvedValueOnce(
                false,
              );
              await act(async () => device.resolve({ success: true }));
              expect(ui.button(t.signIn)).toBeDefined();
              expect(offline.purge).toHaveBeenCalledOnce();
              break;
            case "register":
              await ui.press(t.registrationOpen);
              expect(ui.child(Registration)?.session).toBe(transport);
              break;
            case "returnLogin":
              await act(async () =>
                ui
                  .child(Registration)!
                  [v as "onBack" | "onComplete" | "onInterrupted"](),
              );
              if (v === "onInterrupted")
                expect(ui.notice()).toContain(t.registrationUncertain);
              else {
                expect(ui.button(t.signIn)).toBeDefined();
                if (v === "onComplete")
                  expect(ui.notice()).toContain(t.registrationComplete);
              }
              break;
            case "credentials":
              transport.start.mockReturnValueOnce(started.promise);
              await ui.change(t.email, "user@example.test");
              await ui.change(t.password, "synthetic");
              await act(async () => {
                void ui.button(t.signIn)!.onPress!();
              });
              expect(transport.start).toHaveBeenCalledExactlyOnceWith(
                "user@example.test",
                "synthetic",
              );
              expect(ui.button(t.signIn)?.disabled).toBe(true);
              break;
            case "startError":
              await act(async () => {
                if (v === "offline") started.reject(Error("offline"));
                else
                  started.resolve(
                    v === "shape"
                      ? Response.json({}, { status: 202 })
                      : status(400),
                  );
              });
              if (v !== "offline") expect(ui.field(t.password).value).toBe("");
              else expect(ui.button(t.signIn)?.disabled).toBe(false);
              expect(ui.notice()).toContain(
                v === "offline" ? t.offline : t.error,
              );
              break;
            case "challenge":
              await act(async () =>
                started.resolve(Response.json(challenge, { status: 202 })),
              );
              expect(ui.button(t.verify)).toBeDefined();
              break;
            case "invalidCode":
              if (v === "back") {
                await ui.press(t.back);
                expect(ui.field(t.email).value).toBe("");
              } else {
                await ui.change(t.code, "bad");
                await ui.press(t.verify);
                expect(ui.notice()).toContain(t.error);
              }
              expect(transport.verify).not.toHaveBeenCalled();
              break;
            case "verify":
              transport.verify.mockReturnValueOnce(verified.promise);
              await ui.change(t.code, code.toLowerCase());
              await act(async () => {
                void ui.button(t.verify)!.onPress!();
              });
              expect(transport.verify).toHaveBeenCalledExactlyOnceWith({
                ...challenge,
                code,
              });
              break;
            case "error":
              await act(async () => {
                if (v === "offline") verified.reject(Error("offline"));
                else verified.resolve(status(v === "shape" ? 409 : 400));
              });
              expect(ui.notice()).toContain(t.error);
              expect(ui.button(t.signOut)).toBeUndefined();
              break;
            case "select":
              await act(async () =>
                verified.resolve(
                  Response.json(
                    {
                      status: "selection-required",
                      sessions: [
                        {
                          id: sessionId,
                          deviceLabel: v === "named" ? "Test" : "",
                        },
                      ],
                    },
                    { status: 409 },
                  ),
                ),
              );
              expect(ui.contents()).toContain(t.choose);
              break;
            case "replace":
              transport.verify.mockResolvedValueOnce(status(200));
              await ui.press(v === "named" ? "Test" : t.unnamed);
              expect(transport.verify).toHaveBeenLastCalledWith({
                ...challenge,
                code,
                selectedSessionId: sessionId,
              });
              valid();
              break;
            case "active":
              await act(async () => device.resolve({ success: true }));
              valid();
              expect(transport.read).toHaveBeenCalledWith(
                "/api/v1/appointments/list",
                { limit: 25 },
              );
              break;
            case "background":
              await background();
              expect(transport.lock).toHaveBeenCalled();
              expect(offline.lock).toHaveBeenCalled();
              expect(ui.contents()).toContain(t.locked);
              expect(ui.button(t.signOut)).toBeUndefined();
              break;
            case "logout":
              offline.purge.mockReturnValueOnce(purged.promise);
              await act(async () => {
                void ui.button(t.signOut)!.onPress!();
              });
              expect(ui.button(t.retryCleanup)?.disabled).toBe(true);
              expect(transport.signOut).not.toHaveBeenCalled();
              break;
            case "closed":
              transport.signOut.mockResolvedValueOnce(v === "confirmed");
              await act(async () => purged.resolve(true));
              expect(ui.button(t.signIn)).toBeDefined();
              if (v === "uncertain")
                expect(ui.notice()).toContain(t.logoutUnknown);
              break;
            case "retry":
              if (v === "signout")
                transport.signOut.mockRejectedValueOnce(Error("offline"));
              await act(async () => purged.resolve(v === "signout"));
              expect(ui.notice()).toContain(t.cleanup);
              await ui.press(t.retryCleanup);
              expect(transport.purge).toHaveBeenCalledOnce();
              expect(ui.button(t.signIn)).toBeDefined();
              expect(ui.notice()).toContain(t.logoutUnknown);
              break;
            default:
              throw Error(action);
          }
        }
      });

it.each(["es-MX", "en-US"] as const)(
  "retries offline session checks and offers safe sign-in in %s",
  async (locale) => {
    const { transport, offline } = fixture();
    transport.loadCurrentSession.mockResolvedValue({ status: "offline" });
    const ui = await mount(() => MobileApp({ apiOrigin }), "light");
    if (locale === "en-US") await ui.press("EN");
    const t = connectionMessages[locale];
    await ui.press(strings[locale].unlock);
    expect(ui.notice()).toContain(t.detail);
    expect(ui.button(t.local)).toBeDefined();
    await ui.press(t.dark);
    expect(ui.button(t.light)).toBeDefined();
    await ui.press(t.retry);
    expect(mock.device).toHaveBeenCalledTimes(2);
    expect(transport.loadCurrentSession).toHaveBeenCalledTimes(2);
    await ui.press(t.signIn);
    expect(ui.button(strings[locale].signIn)).toBeDefined();
    expect(ui.field(strings[locale].password).value).toBe("");
    expect(transport.lock).toHaveBeenCalled();
    expect(offline.lock).toHaveBeenCalled();
    expect(offline.purge).not.toHaveBeenCalled();
    expect(offline.open).not.toHaveBeenCalled();
    expect(transport.write).not.toHaveBeenCalled();
  },
);
