import { act, mount } from "./coverage-mobile-controls";

import { it, expect, vi } from "vitest";

import { ApprovalChallenge } from "../src/ApprovalChallenge";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/approval.json";

const write = vi.fn();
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
    onApplied = vi.fn();
  const ui = await mount(() =>
    ApprovalChallenge({
      session: { write } as Parameters<typeof ApprovalChallenge>[0]["session"],
      locale: es ? "es-MX" : "en-US",
      requestId,
      onUnauthorized,
      onApplied,
    }),
  );
  const ask = es ? "Solicitar código" : "Request code",
    start = es ? "Confirmar solicitud de código" : "Confirm code request",
    back = es ? "Volver" : "Back";
  const code = es ? "Código de aprobación" : "Approval code",
    resend = es ? "Solicitar reenvío" : "Request resend",
    review = es ? "Revisar aprobación" : "Review approval",
    approve = es ? "Confirmar aprobación" : "Confirm approval",
    repeat = es ? "Reintentar aprobación" : "Retry approval";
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
        expect(ui.button(back)).toBeUndefined();
        break;
      case "startError":
        await act(async () => first.resolve(failure!));
        expect(ui.button(ask)).toBeDefined();
        expect(ui.button(review)?.disabled).not.toBe(true);
        expect(ui.notice()[0]).toContain(
          es ? "La solicitud anterior" : "The previous request",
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
        expect(ui.button(ask)).toBeUndefined();
        break;
      case "repeatStart":
      case "challenge":
        if (action === "repeatStart") {
          write.mockResolvedValueOnce(
            Response.json({ challengeId }, { status: 202 }),
          );
          await ui.press(
            es ? "Reintentar solicitud de código" : "Retry code request",
          );
          expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
        } else
          await act(async () =>
            first.resolve(Response.json({ challengeId }, { status: 202 })),
          );
        expect(ui.field(code).value).toBe("");
        expect(ui.button(review)?.disabled).not.toBe(true);
        expect(ui.notice()[0]).toContain(
          es ? "Solicitud recibida" : "Request received",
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
        expect(ui.field(code)).toMatchObject({ editable: false });
        break;
      case "resendFail":
        await act(async () => second.resolve(status(400)));
        expect(ui.notice()[0]).toContain(
          es ? "No se confirmó el reenvío" : "Resend was not confirmed",
        );
        expect(ui.field(code)).toMatchObject({ editable: false });
        expect(ui.button(review)?.disabled).toBe(true);
        break;
      case "resendUncertain":
        await act(async () => second.resolve(status(503)));
        expect(ui.field(code)).toMatchObject({ editable: false });
        expect(ui.button(review)?.disabled).toBe(true);
        break;
      case "repeatResend":
        write.mockResolvedValueOnce(status(202));
        await ui.press(es ? "Reintentar reenvío" : "Retry resend");
        expect(write.mock.calls[2]).toEqual(write.mock.calls[1]);
        expect(ui.field(code)).toMatchObject({ editable: true });
        expect(ui.notice()[0]).toContain(es ? "Usa solo" : "Use only");
        break;
      case "prepare":
        await ui.change(code, "abcd2345");
        expect(ui.field(code).value).toBe("abcd2345");
        await ui.press(review);
        expect(ui.tags("TextInput")).toHaveLength(0);
        expect(ui.contents()).not.toContain("ABCD2345");
        expect(ui.button(ask)).toBeUndefined();
        expect(write).toHaveBeenCalledTimes(1);
        break;
      case "back":
        await ui.press(back);
        expect(ui.field(code).value).toBe("");
        expect(ui.button(review)?.disabled).not.toBe(true);
        break;
      case "approve":
        write.mockReturnValueOnce(second.promise);
        await ui.press(approve);
        expect(write).toHaveBeenLastCalledWith(base + "/approve", {
          challengeId,
          requestKey: keyPattern,
          code: "ABCD2345",
        });
        expect(ui.button(repeat)?.disabled).toBe(true);
        break;
      case "refusal":
        await act(async () => second.resolve(failure!));
        expect(ui.field(code).value).toBe("");
        expect(ui.notice()[0]).toContain(
          es ? "No se aprobó" : "The request was not approved",
        );
        expect(ui.button(review)?.disabled).not.toBe(true);
        break;
      case "uncertain":
        await act(async () => second.resolve(status(503)));
        expect(ui.button(back)).toBeUndefined();
        expect(ui.button(ask)).toBeUndefined();
        expect(onApplied).not.toHaveBeenCalled();
        break;
      case "success":
      case "retry":
        if (action === "retry") {
          write.mockResolvedValueOnce(status(204));
          await ui.press(repeat);
          expect(write.mock.calls[2]).toEqual(write.mock.calls[1]);
        } else await act(async () => second.resolve(status(204)));
        expect(ui.button(repeat)).toBeUndefined();
        expect(onApplied).toHaveBeenCalledOnce();
        expect(ui.button(review)?.disabled).not.toBe(true);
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
  for (const code of [400, 409])
    it(lang + "start " + code, () => replay("Failed", es, status(code)));
  for (const code of [400, 403, 409])
    it(lang + "approval " + code, () => replay("Refused", es, status(code)));
  for (const [i, failure] of [
    status(403),
    status(404),
    status(503),
    Response.json({ challengeId: 3 }, { status: 202 }),
    Response.json({ challengeId: "bad" }, { status: 202 }),
  ].entries())
    it(lang + "restart " + i, () => replay("Restarted", es, failure));
}
