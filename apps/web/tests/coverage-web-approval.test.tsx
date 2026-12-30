import { act } from "react";
import { it, expect, vi } from "vitest";
import { mount } from "./coverage-web-controls";
import { ApproveChangeRequest } from "../src/ApproveChangeRequest";
import { post } from "../src/http";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/approval.json";
vi.mock("../src/http", () => ({ post: vi.fn() }));
const write = vi.mocked(post);
const requestId = "11111111-1111-4111-8111-111111111111";
const challengeId = "22222222-2222-4222-8222-222222222222";
const status = (code: number) => new Response(null, { status: code });
const base = "/api/v1/approval/" + requestId;
const keyPattern = expect.stringMatching(/^[a-f0-9-]{36}$/);
async function replay(
  key: keyof typeof traces,
  es: boolean,
  failure?: Response,
) {
  const onUnauthorized = vi.fn(),
    onLockChange = vi.fn(),
    onApplied = vi.fn();
  const ui = await mount(() =>
    ApproveChangeRequest({
      locale: es ? "es-MX" : "en-US",
      requestId,
      onUnauthorized,
      onLockChange,
      onApplied,
    }),
  );
  const ask = es ? "Aprobar solicitud" : "Approve request",
    start = es ? "Confirmar solicitud de código" : "Confirm code request",
    back = es ? "Volver" : "Back";
  const code = es ? "Código de aprobación" : "Approval code",
    resend = es ? "Solicitar otro código" : "Request another code",
    review = es ? "Revisar aprobación" : "Review approval",
    approve = es
      ? "Confirmar o reintentar aprobación"
      : "Confirm or retry approval";
  const first = Promise.withResolvers<Response>(),
    second = Promise.withResolvers<Response>();
  for (const [action] of traces[key]) {
    switch (action) {
      case "ask":
        await ui.press(ask);
        expect(ui.button(start)).toBeDefined();
        expect(write).not.toHaveBeenCalled();
        break;
      case "cancel":
        await ui.press(back);
        expect(ui.button(ask)).toBeDefined();
        expect(write).not.toHaveBeenCalled();
        break;
      case "start":
        write.mockReturnValueOnce(first.promise);
        await ui.press(start);
        expect(write).toHaveBeenCalledExactlyOnceWith(base + "/start", {
          requestKey: keyPattern,
        });
        expect(onLockChange).toHaveBeenCalledExactlyOnceWith(true);
        break;
      case "startError":
        await act(async () => first.resolve(failure!));
        expect(ui.button(ask)).toBeDefined();
        expect(onLockChange).toHaveBeenLastCalledWith(false);
        expect(ui.notice()[0]).toContain(
          es ? "No se pudo iniciar" : "Could not start",
        );
        break;
      case "startDenied":
      case "resendDenied":
      case "denied":
        await act(async () =>
          (action === "startDenied" ? first : second).resolve(status(401)),
        );
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "startUncertain":
        await act(async () => first.resolve(failure!));
        expect(ui.button(back)).toBeUndefined();
        expect(onLockChange).toHaveBeenLastCalledWith(true);
        break;
      case "repeatStart":
      case "challenge":
        if (action === "repeatStart") {
          write.mockResolvedValueOnce(Response.json({ challengeId }));
          await ui.press(es ? "Reintentar solicitud" : "Retry request");
          expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
        } else
          await act(async () => first.resolve(Response.json({ challengeId })));
        expect(ui.field(code).value).toBe("");
        expect(onLockChange).toHaveBeenLastCalledWith(false);
        expect(ui.notice()[0]).toContain(
          es ? "no confirma su entrega" : "delivery is not confirmed",
        );
        break;
      case "invalid":
        await ui.change(code, "00000000");
        await ui.press(review);
        expect(ui.notice()[0]).toContain(
          es ? "ocho caracteres" : "eight-character",
        );
        expect(write).toHaveBeenCalledTimes(1);
        break;
      case "resend":
        await ui.change(code, "abcd2345");
        write.mockReturnValueOnce(second.promise);
        await ui.press(resend);
        expect(write).toHaveBeenLastCalledWith(base + "/resend", {
          challengeId,
          requestKey: keyPattern,
        });
        expect(ui.field(code).value).toBe("");
        expect(ui.field(code).disabled).toBe(true);
        break;
      case "resendFail":
        await act(async () => second.resolve(status(400)));
        expect(ui.notice()[0]).toContain(
          es ? "No se pudo solicitar" : "Could not request",
        );
        expect(ui.field(code).disabled).toBe(false);
        expect(onLockChange).toHaveBeenLastCalledWith(false);
        break;
      case "resendUncertain":
        await act(async () => second.resolve(status(503)));
        expect(ui.field(code).disabled).toBe(true);
        expect(ui.button(review)?.disabled).toBe(true);
        break;
      case "repeatResend":
        write.mockResolvedValueOnce(status(202));
        await ui.press(es ? "Reintentar reenvío" : "Retry resend");
        expect(write.mock.calls[2]).toEqual(write.mock.calls[1]);
        expect(ui.field(code).disabled).toBe(false);
        expect(ui.notice()[0]).toContain(
          es ? "El anterior" : "The previous code",
        );
        break;
      case "prepare":
        await ui.change(code, "abcd2345");
        expect(ui.field(code).value).toBe("ABCD2345");
        await ui.press(review);
        expect(ui.tags("input")).toHaveLength(0);
        expect(ui.contents()).not.toContain("ABCD2345");
        expect(onLockChange).toHaveBeenLastCalledWith(true);
        expect(write).toHaveBeenCalledTimes(1);
        break;
      case "back":
        await ui.press(back);
        expect(ui.field(code).value).toBe("");
        expect(onLockChange).toHaveBeenLastCalledWith(false);
        break;
      case "approve":
        write.mockReturnValueOnce(second.promise);
        await ui.press(approve);
        expect(write).toHaveBeenLastCalledWith(base + "/approve", {
          challengeId,
          requestKey: keyPattern,
          code: "ABCD2345",
        });
        expect(ui.button(approve)?.disabled).toBe(true);
        break;
      case "refusal":
        await act(async () => second.resolve(failure!));
        expect(ui.field(code).value).toBe("");
        expect(ui.notice()[0]).toContain(
          es ? "No se pudo aprobar" : "Could not approve",
        );
        expect(onLockChange).toHaveBeenLastCalledWith(false);
        break;
      case "uncertain":
        await act(async () => second.resolve(status(503)));
        expect(ui.button(back)).toBeUndefined();
        expect(onLockChange).toHaveBeenLastCalledWith(true);
        expect(onApplied).not.toHaveBeenCalled();
        break;
      case "success":
      case "retry":
        if (action === "retry") {
          write.mockResolvedValueOnce(status(204));
          await ui.press(approve);
          expect(write.mock.calls[2]).toEqual(write.mock.calls[1]);
        } else await act(async () => second.resolve(status(204)));
        expect(ui.notice()).toEqual([
          es
            ? "Aprobación confirmada por el servidor."
            : "Approval confirmed by the server.",
        ]);
        expect(onApplied).toHaveBeenCalledOnce();
        expect(onLockChange).toHaveBeenLastCalledWith(false);
        break;
      default:
        throw Error(action);
    }
  }
  if (!["Resolved", "Done"].includes(key))
    expect(onApplied).not.toHaveBeenCalled();
}
for (const es of [true, false]) {
  const lang = es ? "es " : "en ";
  for (const key of [
    "Cancelled",
    "Expired",
    "Invalid",
    "Unauthorized",
    "Rejected",
    "Resent",
    "Aborted",
    "Denied",
    "Resolved",
    "Done",
  ] as const)
    it(lang + key, () => replay(key, es));
  for (const code of [400, 403, 404, 409])
    it(lang + "start " + code, () => replay("Failed", es, status(code)));
  for (const code of [400, 403, 409])
    it(lang + "approval " + code, () => replay("Refused", es, status(code)));
  for (const [i, failure] of [
    status(503),
    Response.json({ challengeId: 3 }),
    Response.json({ challengeId: "bad" }),
  ].entries())
    it(lang + "restart " + i, () => replay("Restarted", es, failure));
}
