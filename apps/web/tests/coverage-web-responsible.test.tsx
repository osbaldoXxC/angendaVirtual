import { act } from "react";
import { it, expect, vi } from "vitest";
import { mount } from "./coverage-web-controls";
import { AssignResponsible } from "../src/AssignResponsible";
import { assignmentMessages } from "../src/assignment-messages";
import { getWithSession, post } from "../src/http";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/responsible.json";
vi.mock("../src/http", () => ({ getWithSession: vi.fn(), post: vi.fn() }));
const get = vi.mocked(getWithSession),
  write = vi.mocked(post);
const appointmentId = "11111111-1111-4111-8111-111111111111",
  assistantId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  cursor = "33333333-3333-4333-8333-333333333333";
const link = { alias: "Luna", id: appointmentId, assistantId, role: "OWNER" };
const status = (code: number) => new Response(null, { status: code });
async function replay(
  key: keyof typeof traces,
  es: boolean,
  failure?: Response | Error,
  noKey = false,
) {
  const onUnauthorized = vi.fn(),
    onChanged = vi.fn(),
    onClose = vi.fn();
  const locale = es ? "es-MX" : "en-US",
    t = assignmentMessages[locale];
  const list = Promise.withResolvers<Response>(),
    submission = Promise.withResolvers<Response>();
  const lookup = traces[key][0][0] === "lookup";
  get.mockReturnValueOnce(
    lookup
      ? list.promise
      : Promise.resolve(Response.json({ items: [], nextCursor: null })),
  );
  const ui = await mount(() =>
    AssignResponsible({
      locale,
      appointmentId,
      baseVersion: 2,
      onUnauthorized,
      onChanged,
      onClose,
    }),
  );
  for (const [action] of traces[key]) {
    switch (action) {
      case "lookup":
      case "self":
        if (action === "self") {
          get.mockClear();
          get.mockReturnValueOnce(list.promise);
          await ui.press(t.selectSelf);
        }
        expect(get).toHaveBeenCalledExactlyOnceWith(
          action === "lookup"
            ? "/api/v1/assistant-links/"
            : "/api/v1/appointments/mine",
        );
        break;
      case "error":
      case "failed":
        await act(async () =>
          failure instanceof Error
            ? list.reject(failure)
            : list.resolve(failure!),
        );
        expect(ui.notice()).toEqual([
          action === "error" ? t.linkError : t.unavailable,
        ]);
        break;
      case "expired":
      case "denied":
      case "unauthorized":
        await act(async () =>
          (action === "unauthorized" ? submission : list).resolve(status(401)),
        );
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "empty":
        await act(async () =>
          list.resolve(
            Response.json({
              items: [{ ...link, role: "ASSISTANT" }],
              nextCursor: null,
            }),
          ),
        );
        expect(ui.contents()).toContain(t.noLinks);
        expect(ui.button(t.select)).toBeUndefined();
        break;
      case "first":
        await act(async () =>
          list.resolve(Response.json({ items: [link], nextCursor: cursor })),
        );
        expect(ui.tags("option").slice(1)).toHaveLength(1);
        break;
      case "more":
        get.mockResolvedValueOnce(
          Response.json({
            items: [{ ...link, id: cursor, assistantId: appointmentId }],
            nextCursor: null,
          }),
        );
        await ui.press(t.more);
        expect(get).toHaveBeenLastCalledWith(
          "/api/v1/assistant-links/page/" + cursor,
        );
        expect(ui.tags("option").slice(1)).toHaveLength(2);
        break;
      case "pick":
        await ui.change(t.id, assistantId);
        expect(ui.field(t.id).value).toBe(assistantId);
        break;
      case "identify":
        await act(async () =>
          list.resolve(Response.json({ ownerId: assistantId.toUpperCase() })),
        );
        expect(ui.field(t.id).value).toBe(assistantId);
        break;
      case "cancel":
        await ui.press(t.close);
        expect(onClose).toHaveBeenCalledOnce();
        expect(write).not.toHaveBeenCalled();
        break;
      case "manual":
        if (noKey) {
          get.mockResolvedValueOnce(Response.json({ ownerId: assistantId }));
          await ui.press(t.selectSelf);
        } else await ui.change(t.id, "invalid");
        break;
      case "invalid":
        if (noKey) vi.stubGlobal("crypto", undefined);
        await ui.submit();
        expect(ui.notice()).toEqual([noKey ? t.noKey : t.invalid]);
        expect(write).not.toHaveBeenCalled();
        break;
      case "review":
        await ui.submit();
        expect(ui.contents()).toContain(t.warning);
        expect(ui.contents()).not.toContain(assistantId);
        expect(write).not.toHaveBeenCalled();
        break;
      case "back":
        await ui.press(t.back);
        expect(ui.field(t.id).value).toBe(assistantId);
        expect(write).not.toHaveBeenCalled();
        break;
      case "confirm":
        write.mockReturnValueOnce(submission.promise);
        await ui.press(t.confirm);
        expect(write).toHaveBeenCalledExactlyOnceWith(
          "/api/v1/appointments/" + appointmentId + "/assign",
          {
            assigneeId: assistantId,
            baseVersion: 2,
            requestKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
          },
        );
        expect(ui.button(t.close)?.disabled).toBe(true);
        break;
      case "refused": {
        const response = failure as Response;
        await act(async () => submission.resolve(response));
        expect(ui.notice()).toEqual([
          response.status === 400
            ? t.invalid
            : [403, 404].includes(response.status)
              ? t.denied
              : t.conflict,
        ]);
        expect(ui.button(t.retry)).toBeUndefined();
        break;
      }
      case "uncertain":
        await act(async () =>
          failure instanceof Error
            ? submission.reject(failure)
            : submission.resolve(failure!),
        );
        expect(ui.notice()).toEqual([
          failure instanceof Response && failure.status === 503
            ? t.unavailable
            : t.uncertain,
        ]);
        expect(ui.button(t.close)?.disabled).toBe(true);
        expect(onChanged).not.toHaveBeenCalled();
        break;
      case "retry":
      case "saved": {
        const receipt = Response.json({ version: 3 });
        if (action === "retry") {
          write.mockResolvedValueOnce(receipt);
          await ui.press(t.retry);
          expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
        } else await act(async () => submission.resolve(receipt));
        expect(onChanged).toHaveBeenCalledOnce();
        expect(ui.notice()).toEqual([t.success]);
        expect(ui.button(t.close)?.disabled).toBe(false);
        break;
      }
      default:
        throw Error(action);
    }
  }
  if (!["Saved", "Resolved"].includes(key))
    expect(onChanged).not.toHaveBeenCalled();
}
for (const es of [true, false]) {
  const lang = es ? "es " : "en ";
  for (const key of [
    "Expired",
    "Empty",
    "Denied",
    "Cancelled",
    "Invalid",
    "Back",
    "Unauthorized",
    "Saved",
  ] as const)
    it(lang + key, () => replay(key, es));
  it(lang + "no key", () => replay("Invalid", es, undefined, true));
  for (const code of [400, 403, 404, 409, 412])
    it(lang + "rejection " + code, () => replay("Refused", es, status(code)));
  for (const [i, failure] of [
    status(500),
    status(503),
    new Error("timeout"),
    Response.json({ version: 2 }),
    Response.json({ version: 1.5 }),
  ].entries())
    it(lang + "retry " + i, () => replay("Resolved", es, failure));
}
for (const [i, invalid] of [
  { items: null },
  { nextCursor: 3 },
  { nextCursor: "bad" },
  ...[
    { id: 3 },
    { id: "bad" },
    { role: "UNKNOWN" },
    { assistantId: 2 },
    { assistantId: "bad" },
  ].map((p) => ({ items: [{ ...link, ...p }] })),
].entries())
  it("invalid link " + i, () =>
    replay(
      "Error",
      false,
      Response.json({ items: [], nextCursor: null, ...invalid }),
    ),
  );
for (const key of ["Error", "Failed"] as const) {
  it(key + " timeout", () => replay(key, false, new Error("timeout")));
  it(key + " failed", () => replay(key, false, status(500)));
}
for (const ownerId of [1, "bad"])
  it("bad owner " + ownerId, () =>
    replay("Failed", false, Response.json({ ownerId })),
  );
