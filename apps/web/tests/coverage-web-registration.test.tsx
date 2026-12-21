import { test, vi, expect } from "vitest";
import { Registration } from "../src/Registration";
import { mount } from "./coverage-web-controls";
import { post } from "../src/http";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/registration.json";
vi.mock("../src/http", () => ({ post: vi.fn() }));
const write = vi.mocked(post);
for (const locale of ["es-MX", "en-US"] as const)
  for (const [scenario, steps] of Object.entries(traces)) {
    const t = (es: string, en: string) => (locale === "es-MX" ? es : en);
    for (const mode of ["Failed", "Unavailable", "Denied"].includes(scenario)
      ? ["offline", "refused"]
      : ["normal"])
      test([locale, scenario, mode].join(" "), async () => {
        const onBack = vi.fn(),
          email = "sample@example.invalid",
          password = "demo-only-value",
          code = "123456";
        const ui = await mount(() => Registration({ locale, onBack }));
        await ui.change(t("Correo electrónico", "Email address"), email);
        function respond(status: number) {
          write.mockResolvedValueOnce(new Response(null, { status }));
        }
        function fail() {
          if (mode === "offline") write.mockRejectedValueOnce(Error("offline"));
          else respond(400);
        }
        function assertError() {
          expect(ui.notice()[0]).toContain(
            mode === "offline"
              ? t("No se pudo confirmar", "The result could not")
              : t("No se pudo completar", "Registration could not"),
          );
          expect(ui.tags("form")).toHaveLength(1);
        }
        for (const [action] of steps) {
          switch (action) {
            case "leave":
            case "returnLogin":
              await ui.press(t("Volver a iniciar sesión", "Back to sign in"));
              expect(onBack).toHaveBeenCalledOnce();
              break;
            case "failRequest":
              fail();
              await ui.submit();
              assertError();
              expect(ui.tags("input")).toHaveLength(1);
              break;
            case "requestCode":
              respond(202);
              await ui.submit();
              expect(write).toHaveBeenCalledWith("/api/v1/auth/register", {
                email,
              });
              expect(ui.notice()[0]).toContain(
                t("Si corresponde", "If applicable"),
              );
              break;
            case "resend":
            case "failResend":
              if (action === "resend") respond(202);
              else fail();
              await ui.press(
                t("Solicitar otro código", "Request another code"),
              );
              expect(write).toHaveBeenLastCalledWith(
                "/api/v1/auth/email/resend",
                { email },
              );
              if (action === "failResend") assertError();
              else
                expect(ui.notice()[0]).toContain(
                  t("Si corresponde", "If applicable"),
                );
              break;
            case "mismatch":
            case "rejectCode":
            case "acceptCode":
              await ui.change(
                t("Código de verificación", "Verification code"),
                code,
              );
              await ui.change(t("Nueva contraseña", "New password"), password);
              await ui.change(
                t("Confirmar contraseña", "Confirm password"),
                action === "mismatch" ? "other" : password,
              );
              if (action === "acceptCode") respond(204);
              if (action === "rejectCode") fail();
              await ui.submit();
              if (action === "mismatch") {
                expect(write).toHaveBeenCalledTimes(1);
                expect(ui.notice()).toEqual([
                  t("Las contraseñas no coinciden.", "Passwords do not match."),
                ]);
                break;
              }
              expect(write).toHaveBeenLastCalledWith(
                "/api/v1/auth/email/verify",
                { email, password, code },
              );
              if (action === "rejectCode") assertError();
              else {
                expect(ui.tags("input")).toHaveLength(0);
                expect(ui.notice()[0]).toContain(
                  t("Cuenta creada.", "Account created."),
                );
              }
              break;
            default:
              throw Error(action);
          }
        }
      });
  }
