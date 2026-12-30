import { mount } from "./coverage-mobile-controls";
import { vi, test, expect } from "vitest";
import { Registration } from "../src/Registration";
import { registrationMessages } from "../src/registration-messages";
import traces from "../../../docs/operacion/evidencias/I02/T-030c/registration.json";
const email = "sample@example.invalid";
for (const locale of ["es-MX", "en-US"] as const)
  for (const [scenario, steps] of Object.entries(traces)) {
    const failures = ["400", "503", "offline"];
    const variants: Record<string, string[]> = {
      Error: failures,
      Resent: ["202", ...failures],
      InvalidInput: ["short", "long", "code", "mismatch", "nfc"],
      Denied: failures,
      Created: ["min", "max"],
    };
    for (const variant of variants[scenario] ?? ["normal"])
      test([locale, scenario, variant].join(" "), async () => {
        const session = {
          registerAccount: vi.fn(),
          verifyRegistration: vi.fn(),
          resendRegistration: vi.fn(),
        };
        const onBack = vi.fn(),
          onInterrupted = vi.fn(),
          onComplete = vi.fn(),
          t = registrationMessages[locale];
        const ui = await mount(() =>
          Registration({
            locale,
            session: session as Parameters<typeof Registration>[0]["session"],
            onBack,
            onInterrupted,
            onComplete,
          }),
        );
        function reply(call: typeof session.registerAccount, status: string) {
          if (status === "offline")
            call.mockRejectedValueOnce(Error("offline"));
          else
            call.mockResolvedValueOnce(
              new Response(null, { status: Number(status) }),
            );
        }
        const error = variant === "400" ? t.invalid : t.uncertain;
        for (const [action] of steps) {
          switch (action) {
            case "cancel":
              await ui.change(t.email, email);
              await ui.press(t.back);
              expect(onBack).toHaveBeenCalledOnce();
              expect(ui.field(t.email).value).toBe("");
              break;
            case "blank":
              await ui.change(t.email, " ");
              await ui.press(t.continue);
              expect(session.registerAccount).not.toHaveBeenCalled();
              expect(ui.notice()).toContain(t.invalid);
              break;
            case "request":
            case "fail":
              await ui.change(t.email, email);
              reply(
                session.registerAccount,
                action === "request" ? "202" : variant,
              );
              await ui.press(t.continue);
              expect(session.registerAccount).toHaveBeenCalledWith(email);
              expect(ui.notice()).toContain(
                action === "request" ? t.generic : error,
              );
              break;
            case "resend":
              await ui.change(t.code, "abcdefgh");
              reply(session.resendRegistration, variant);
              await ui.press(t.resend);
              expect(session.resendRegistration).toHaveBeenCalledWith(email);
              expect(ui.field(t.code).value).toBe("");
              expect(ui.notice()).toContain(
                variant === "202" ? t.generic : error,
              );
              break;
            case "invalid":
            case "refuse":
            case "verifyCode": {
              const password =
                variant === "nfc"
                  ? "e\u0301".repeat(6)
                  : "x".repeat(
                      { short: 11, long: 1025, max: 1024 }[variant] ?? 12,
                    );
              await ui.change(t.code, variant === "code" ? "abc" : "abcdefgh");
              await ui.change(t.password, password);
              await ui.change(
                t.confirmPassword,
                variant === "mismatch" ? "other" : password,
              );
              if (action !== "invalid")
                reply(
                  session.verifyRegistration,
                  action === "refuse" ? variant : "204",
                );
              await ui.press(t.verify);
              if (action === "invalid") {
                expect(session.verifyRegistration).not.toHaveBeenCalled();
                expect(ui.notice()).toContain(t.invalid);
                break;
              }
              expect(session.verifyRegistration).toHaveBeenCalledWith(
                email,
                "ABCDEFGH",
                password,
              );
              for (const label of [t.password, t.confirmPassword, t.code])
                expect(ui.field(label).value).toBe("");
              if (action === "verifyCode")
                expect(onComplete).toHaveBeenCalledOnce();
              else {
                expect(onComplete).not.toHaveBeenCalled();
                expect(ui.notice()).toContain(error);
              }
              break;
            }
            default:
              throw Error(action);
          }
        }
      });
  }
