import { act, mount, background } from "./coverage-mobile-controls";
import { expect, it, vi } from "vitest";
import { PushConsent } from "../src/PushConsent";
import traces from "../../../docs/operacion/evidencias/I02/T-030c/push.json";
const expo = vi.hoisted(() => ({
  permission: vi.fn(),
  request: vi.fn(),
  channel: vi.fn(),
  token: vi.fn(),
  device: vi.fn(),
  uuid: vi.fn(),
  project: { projectId: "" },
}));
vi.mock("expo-crypto", () => ({ randomUUID: expo.uuid }));
vi.mock("expo-constants", () => ({ default: { easConfig: expo.project } }));
vi.mock("../src/push-device-id", () => ({ getPushDeviceId: expo.device }));
vi.mock("expo-notifications", () => ({
  getPermissionsAsync: expo.permission,
  requestPermissionsAsync: expo.request,
  setNotificationChannelAsync: expo.channel,
  getExpoPushTokenAsync: expo.token,
  AndroidImportance: { DEFAULT: 3 },
}));
const projectId = "11111111-1111-4111-8111-111111111111",
  deviceId = "22222222-2222-4222-8222-222222222222",
  requestKey = "33333333-3333-4333-8333-333333333333",
  token = "ExpoPushToken[synthetic]";
const granted = { status: "granted" },
  denied = { status: "denied", canAskAgain: false };
const status = (status: number) => new Response(null, { status });
for (const es of [true, false])
  for (const [key, steps] of Object.entries(traces)) {
    const variants: Record<string, string[]> = {
      Rejected: ["400", "404", "409"],
      Denied: ["asked", "final"],
      Failed: ["key", "device", "token", "provider"],
      Confirmed: ["server", "offline"],
      Unconfirmed: ["server", "offline"],
      Expired: ["null", "401"],
      Closed: ["null", "401"],
    };
    for (const variant of variants[key] ?? ["base"])
      it([es ? "es" : "en", key, variant].join(" "), async () => {
        const write = vi.fn(),
          onUnauthorized = vi.fn(),
          session = { write } as Parameters<typeof PushConsent>[0]["session"];
        const props = {
          session,
          onUnauthorized,
          locale: es ? ("es-MX" as const) : ("en-US" as const),
        };
        expo.project.projectId = key === "Disabled" ? "" : projectId;
        const ui = await mount(() => {
          const child = PushConsent(props)!;
          return (child.type as (p: typeof props) => React.ReactNode)(
            child.props,
          );
        });
        const enable = es
            ? "Activar en este dispositivo"
            : "Enable on this device",
          disable = es
            ? "Desactivar en este dispositivo"
            : "Disable on this device",
          retry = es
            ? "Reintentar el mismo registro"
            : "Retry the same registration",
          settings = es ? "Abrir ajustes del sistema" : "Open system settings";
        const first = Promise.withResolvers<typeof denied | typeof granted>(),
          sending = Promise.withResolvers<Response | null>(),
          id = Promise.withResolvers<string | null>();
        expect(expo.permission).not.toHaveBeenCalled();
        expect(write).not.toHaveBeenCalled();
        const respond = async (code: number) =>
          act(async () => sending.resolve(status(code)));
        for (const [action] of steps) {
          switch (action) {
            case "missing":
              expect(ui.button(enable)?.disabled).toBe(true);
              expect(ui.contents()).toContain(
                es ? "Falta el identificador" : "The Expo project identifier",
              );
              break;
            case "enable":
              expo.permission.mockReturnValueOnce(first.promise);
              await ui.press(enable);
              expect(expo.channel).toHaveBeenCalledOnce();
              expect(ui.button(disable)?.disabled).toBe(true);
              expect(write).not.toHaveBeenCalled();
              break;
            case "reject":
              expo.request.mockResolvedValueOnce(denied);
              await act(async () =>
                first.resolve({ ...denied, canAskAgain: variant === "asked" }),
              );
              expect(expo.request).toHaveBeenCalledTimes(
                variant === "asked" ? 1 : 0,
              );
              expect(ui.button(settings)).toBeDefined();
              expect(expo.token).not.toHaveBeenCalled();
              expect(write).not.toHaveBeenCalled();
              break;
            case "register":
            case "recheck":
            case "error":
              expo.uuid.mockReturnValueOnce(
                variant === "key" ? "invalid" : requestKey,
              );
              if (variant === "provider")
                expo.token.mockRejectedValueOnce(Error("offline"));
              else
                expo.token.mockResolvedValueOnce({
                  data: variant === "token" ? "bad" : token,
                });
              expo.device.mockResolvedValueOnce(
                variant === "device" ? null : deviceId,
              );
              expo.permission.mockResolvedValueOnce(
                action === "recheck" ? denied : granted,
              );
              expo.request.mockResolvedValueOnce(granted);
              write.mockReturnValueOnce(sending.promise);
              await act(async () =>
                first.resolve(es ? granted : { ...denied, canAskAgain: true }),
              );
              if (action === "error") {
                expect(ui.notice()[0]).toContain(
                  es ? "No se pudo preparar" : "Could not prepare",
                );
                expect(write).not.toHaveBeenCalled();
              } else if (action === "recheck") {
                expect(ui.button(settings)).toBeDefined();
                expect(ui.button(retry)).toBeUndefined();
                expect(write).not.toHaveBeenCalled();
              } else {
                expect(expo.token).toHaveBeenCalledExactlyOnceWith({
                  projectId,
                });
                expect(expo.device).toHaveBeenCalledExactlyOnceWith(true);
                expect(write).toHaveBeenCalledExactlyOnceWith(
                  "/api/v1/push-devices/register",
                  { deviceId, requestKey, token, consent: true },
                );
                expect(ui.button(retry)?.disabled).toBe(true);
              }
              break;
            case "away":
              await background();
              await respond(401);
              expect(ui.contents()).toBe("");
              expect(onUnauthorized).not.toHaveBeenCalled();
              break;
            case "registered":
              await respond(204);
              expect(ui.notice()[0]).toContain(
                es ? "Registro confirmado" : "Registration confirmed",
              );
              expect(ui.button(retry)).toBeUndefined();
              break;
            case "unauthorized":
            case "denied":
              if (action === "denied")
                await act(async () => id.resolve(deviceId));
              await act(async () =>
                sending.resolve(variant === "null" ? null : status(401)),
              );
              expect(onUnauthorized).toHaveBeenCalledOnce();
              break;
            case "refused":
              await respond(Number(variant));
              expect(ui.button(retry)).toBeUndefined();
              expect(ui.notice()[0]).toContain(
                es ? "No se pudo registrar" : "The device could not",
              );
              break;
            case "uncertain":
              if (variant === "server") await respond(503);
              else await act(async () => sending.reject(Error("offline")));
              expect(ui.button(retry)?.disabled).toBe(false);
              expect(ui.notice()[0]).toContain(
                es ? "No se pudo confirmar" : "Registration could not",
              );
              break;
            case "retry":
              expo.permission.mockResolvedValueOnce(granted);
              write.mockResolvedValueOnce(status(204));
              await ui.press(retry);
              expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
              expect(expo.token).toHaveBeenCalledOnce();
              expect(ui.notice()[0]).toContain(
                es ? "Registro confirmado" : "Registration confirmed",
              );
              break;
            case "revoke":
              expo.device.mockReturnValueOnce(id.promise);
              write.mockReturnValueOnce(sending.promise);
              await ui.press(disable);
              expect(expo.device).toHaveBeenCalledExactlyOnceWith(false);
              expect(ui.button(enable)?.disabled).toBe(true);
              break;
            case "absent":
              await act(async () => id.resolve(null));
              expect(write).not.toHaveBeenCalled();
              expect(ui.notice()[0]).toContain(
                es ? "No se encontró" : "No local identifier",
              );
              break;
            case "removed":
            case "unknown":
              await act(async () => id.resolve(deviceId));
              expect(write).toHaveBeenCalledExactlyOnceWith(
                "/api/v1/push-devices/revoke",
                { deviceId },
              );
              if (variant === "offline")
                await act(async () => sending.reject(Error("offline")));
              else await respond(action === "removed" ? 204 : 503);
              expect(ui.notice()[0]).toContain(
                action === "removed"
                  ? es
                    ? "Registro del dispositivo desactivado"
                    : "Device registration disabled"
                  : es
                    ? "No se pudo confirmar"
                    : "Deactivation could not",
              );
              break;
            default:
              throw Error(action);
          }
        }
      });
  }
