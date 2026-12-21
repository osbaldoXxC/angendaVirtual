import { act } from "react";
import { test, expect, vi } from "vitest";
import { mount } from "./coverage-web-controls";
import { RecoveryCodes } from "../src/RecoveryCodes";
import { RegenerateRecoveryCodes } from "../src/RegenerateRecoveryCodes";
import { getWithSession, post } from "../src/http";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/codes.json";
vi.mock("../src/http", () => ({ getWithSession: vi.fn(), post: vi.fn() }));
const codes = Array.from(
  { length: 10 },
  (_, i) => "sample".padEnd(31, "_") + i,
);
const read = vi.mocked(getWithSession),
  write = vi.mocked(post);
for (const locale of ["es-MX", "en-US"] as const)
  for (const [scenario, steps] of Object.entries(traces)) {
    const variants: Record<string, string[]> = {
      Recovered: ["malformed", "server", "offline"],
      Uncertain: [
        "duplicate",
        "short",
        "structure",
        "format",
        "server",
        "offline",
      ],
    };
    for (const variant of variants[scenario] ?? ["normal"])
      test([locale, scenario, variant].join(" "), async () => {
        const deny = vi.fn(),
          t = (es: string, en: string) => (locale === "es-MX" ? es : en);
        const ui = await mount(() =>
          RecoveryCodes({ locale, onUnauthorized: deny }),
        );
        const check = t(
            "Consultar códigos de recuperación",
            "Check recovery codes",
          ),
          prepare = t("Preparar emisión", "Prepare issuance"),
          confirm = t("Confirmar emisión", "Confirm issuance"),
          regen = t("Regenerar códigos", "Regenerate codes");
        const hidden = () => {
          expect(ui.tags("code")).toHaveLength(0);
          expect(ui.contents()).not.toContain(codes[0]);
        };
        const visible = () =>
          expect(ui.tags("code").map((p) => p.children)).toEqual(codes);
        const hide = async () =>
          act(async () => {
            Object.defineProperty(document, "visibilityState", {
              value: "hidden",
            });
            document.dispatchEvent(new Event("visibilitychange"));
          });
        for (const [action] of steps) {
          switch (action) {
            case "expireStatus":
              read.mockResolvedValueOnce(new Response(null, { status: 401 }));
              await ui.press(check);
              expect(deny).toHaveBeenCalledOnce();
              hidden();
              break;
            case "unknown":
              if (variant === "offline")
                read.mockRejectedValueOnce(Error("offline"));
              else
                read.mockResolvedValueOnce(
                  Response.json(
                    { initialized: 1 },
                    { status: variant === "server" ? 500 : 200 },
                  ),
                );
              await ui.press(check);
              expect(ui.notice()).toEqual([
                t(
                  "No se pudo consultar el estado.",
                  "Could not load the status.",
                ),
              ]);
              hidden();
              break;
            case "reload":
            case "issued":
            case "fresh":
              read.mockResolvedValueOnce(
                Response.json({ initialized: action === "issued" }),
              );
              await ui.press(
                action === "reload"
                  ? t("Consultar estado", "Check status")
                  : check,
              );
              expect(read).toHaveBeenLastCalledWith(
                "/api/v1/auth/recovery-codes/status",
              );
              expect(
                ui.button(action === "issued" ? regen : prepare),
              ).toBeDefined();
              hidden();
              break;
            case "regenerate":
              await ui.press(regen);
              expect(ui.child(RegenerateRecoveryCodes)?.locale).toBe(locale);
              hidden();
              break;
            case "cancelRegeneration":
              await act(async () =>
                ui.child(RegenerateRecoveryCodes)!.onClose(),
              );
              expect(ui.button(regen)).toBeDefined();
              hidden();
              break;
            case "replace":
              await act(async () =>
                ui.child(RegenerateRecoveryCodes)!.onIssued(codes),
              );
              visible();
              break;
            case "prepare":
              await ui.press(prepare);
              expect(write).not.toHaveBeenCalled();
              expect(ui.button(confirm)).toBeDefined();
              break;
            case "back":
              await ui.press(t("Volver", "Back"));
              expect(write).not.toHaveBeenCalled();
              expect(ui.button(confirm)).toBeUndefined();
              break;
            case "issue":
              write.mockResolvedValueOnce(
                Response.json({ codes }, { status: 201 }),
              );
              await ui.press(confirm);
              expect(write).toHaveBeenCalledWith(
                "/api/v1/auth/recovery-codes/initialize",
                {},
              );
              visible();
              break;
            case "close":
              await ui.press(t("Cerrar", "Close"));
              hidden();
              expect(ui.button(check)).toBeDefined();
              break;
            case "hide":
              await hide();
              hidden();
              expect(ui.button(check)).toBeDefined();
              break;
            case "race": {
              const pending = Promise.withResolvers<Response>();
              write.mockReturnValueOnce(pending.promise);
              await ui.press(confirm);
              expect(ui.button(t("Cerrar", "Close"))?.disabled).toBe(true);
              await hide();
              await act(async () =>
                pending.resolve(Response.json({ codes }, { status: 201 })),
              );
              hidden();
              expect(ui.button(check)).toBeDefined();
              break;
            }
            case "expireIssue":
              write.mockResolvedValueOnce(new Response(null, { status: 401 }));
              await ui.press(confirm);
              expect(deny).toHaveBeenCalledOnce();
              hidden();
              break;
            case "conflict":
              write.mockResolvedValueOnce(new Response(null, { status: 409 }));
              await ui.press(confirm);
              expect(ui.notice()[0]).toContain(
                t("ya fueron emitidos", "already issued"),
              );
              expect(ui.button(regen)).toBeDefined();
              hidden();
              break;
            case "invalid": {
              const bad = {
                duplicate: Array(10).fill(codes[0]),
                short: codes.slice(1),
                structure: null,
                format: [...codes.slice(1), "bad"],
              }[variant];
              if (variant === "offline")
                write.mockRejectedValueOnce(Error("offline"));
              else
                write.mockResolvedValueOnce(
                  Response.json(
                    { codes: bad },
                    { status: variant === "server" ? 500 : 201 },
                  ),
                );
              await ui.press(confirm);
              expect(ui.notice()[0]).toContain(
                t("No se pudo confirmar", "Issuance could not"),
              );
              hidden();
              break;
            }
            default:
              throw Error(action);
          }
        }
      });
  }
