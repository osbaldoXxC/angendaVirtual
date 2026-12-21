import { act, mount } from "./coverage-mobile-controls";

import { test, expect, vi, afterEach } from "vitest";

import { RegenerateRecoveryCodes } from "../src/RegenerateRecoveryCodes";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/regen.json";

const codes = Array.from(
  { length: 10 },
  (_, i) => "sample".padEnd(31, "_") + i,
);
const write = vi.fn(),
  challengeId = "00000000-0000-4000-8000-000000000001",
  proof = "A".repeat(43);
afterEach(() => {
  vi.useRealTimers();
});
for (const locale of ["es-MX", "en-US"] as const)
  for (const [scenario, steps] of Object.entries(traces)) {
    const variants: Record<string, string[]> = {
      Failed: ["404", "409", "401"],
      Retried: ["500", "malformed", "network"],
      Rejected: ["401", "404", "400"],
      Denied: ["404", "403", "malformed", "network"],
      Refused: ["404", "400", "401"],
      Unknown: ["500", "duplicate", "format", "length", "network"],
    };
    for (const variant of variants[scenario] ?? ["normal"])
      test([locale, scenario, variant].join(" "), async () => {
        vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
        const onIssued = vi.fn(),
          onClose = vi.fn(),
          t = (es: string, en: string) => (locale === "es-MX" ? es : en);
        const ui = await mount(() =>
          RegenerateRecoveryCodes({
            session: { write } as Parameters<
              typeof RegenerateRecoveryCodes
            >[0]["session"],
            locale,
            onIssued,
            onClose,
          }),
        );
        const pass = t("Contraseña", "Password"),
          start = t("Continuar", "Continue"),
          code = t("Código de verificación", "Verification code"),
          verify = t("Verificar", "Verify"),
          replace = t(
            "Confirmar reemplazo de códigos",
            "Confirm code replacement",
          ),
          resend = t("Solicitar reenvío", "Request resend"),
          again = t("Reintentar el mismo reenvío", "Retry the same resend");
        const respond = (status: number, data: unknown = {}) =>
          write.mockResolvedValueOnce(Response.json(data, { status }));
        const failure = (status: number) => {
          if (variant === "network")
            write.mockRejectedValueOnce(Error("offline"));
          else respond(Number(variant) || status);
        };
        const wait = async () =>
          act(async () => {
            vi.setSystemTime(Date.now() + 119000);
            await vi.advanceTimersByTimeAsync(1000);
          });
        for (const [action] of steps) {
          switch (action) {
            case "close":
              await ui.press(t("Cerrar", "Close"));
              expect(onClose).toHaveBeenCalledOnce();
              break;
            case "start":
            case "startError":
            case "noKey":
            case "retryStart":
            case "retry":
              await ui.change(pass, "demo-only-value");
              if (action === "noKey") vi.stubGlobal("crypto", {});
              else if (action === "startError" || action === "retryStart")
                failure(202);
              else respond(202, { challengeId });
              await ui.press(start);
              if (action === "noKey") {
                expect(write).not.toHaveBeenCalled();
                expect(ui.notice()[0]).toContain(
                  t("clave segura", "secure request key"),
                );
                break;
              }
              expect(write).toHaveBeenLastCalledWith(
                "/api/v1/auth/reauth/start",
                { password: "demo-only-value", requestId: expect.any(String) },
              );
              if (action === "retry")
                expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
              if (action === "startError" || action === "retryStart") {
                expect(ui.field(pass).value).toBe("");
                expect(ui.notice()).toHaveLength(1);
              } else
                expect(ui.button(resend + " (120 s)")?.disabled).toBe(true);
              break;
            case "invalid":
              await ui.change(code, "abc");
              await ui.press(verify);
              expect(write).toHaveBeenCalledTimes(1);
              expect(ui.notice()[0]).toContain(t("ocho", "eight"));
              break;
            case "resend":
            case "rejectResend":
            case "lostResend":
            case "noResendKey":
            case "repeat":
              await wait();
              if (action === "noResendKey") vi.stubGlobal("crypto", {});
              else if (action === "rejectResend") failure(401);
              else if (action === "lostResend") respond(503);
              else respond(202);
              await ui.press(action === "repeat" ? again : resend);
              if (action === "noResendKey") {
                expect(write).toHaveBeenCalledTimes(1);
                expect(ui.notice()[0]).toContain(
                  t("clave segura", "secure request key"),
                );
                break;
              }
              expect(write).toHaveBeenLastCalledWith(
                "/api/v1/auth/reauth/resend",
                { challengeId, requestId: expect.any(String) },
              );
              if (action === "repeat")
                expect(write.mock.calls[2]).toEqual(write.mock.calls[1]);
              if (action === "repeat" || action === "resend")
                expect(ui.notice()[0]).toContain(
                  t("Solicitud recibida", "Request received"),
                );
              else expect(ui.notice()).toHaveLength(1);
              break;
            case "verifyCode":
            case "rejectVerify":
              await ui.change(code, "abcdefgh");
              if (action === "verifyCode") respond(200, { proof });
              else failure(200);
              await ui.press(verify);
              expect(write).toHaveBeenLastCalledWith(
                "/api/v1/auth/reauth/verify",
                { challengeId, code: "ABCDEFGH" },
              );
              if (action === "verifyCode")
                expect(ui.button(replace)).toBeDefined();
              else {
                expect(ui.button(replace)).toBeUndefined();
                expect(ui.field(pass).value).toBe("");
                expect(ui.notice()).toHaveLength(1);
              }
              break;
            case "replace":
            case "refuse":
            case "lost":
              if (action === "replace") respond(200, { codes });
              else if (["duplicate", "format", "length"].includes(variant))
                respond(200, {
                  codes:
                    variant === "duplicate"
                      ? Array(10).fill(codes[0])
                      : variant === "length"
                        ? []
                        : [...codes.slice(1), "bad"],
                });
              else failure(500);
              await ui.press(replace);
              expect(write).toHaveBeenLastCalledWith(
                "/api/v1/auth/recovery-codes/regenerate",
                { proof },
              );
              expect(ui.button(replace)).toBeUndefined();
              if (action === "replace")
                expect(onIssued).toHaveBeenCalledWith(codes);
              else {
                expect(onIssued).not.toHaveBeenCalled();
                expect(ui.notice()).toHaveLength(1);
                expect(ui.tags("TextInput")).toHaveLength(
                  action === "lost" ? 0 : 1,
                );
              }
              break;
            default:
              throw Error(action);
          }
        }
      });
  }
