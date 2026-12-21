import { act, mount, text } from "./coverage-mobile-controls";

import { it, expect, vi } from "vitest";

import { DeletedAppointments } from "../src/DeletedAppointments";
import { deletedMessages } from "../src/deleted-messages";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/deleted.json";

const get = vi.fn(),
  write = vi.fn();
const id = "11111111-1111-4111-8111-111111111111",
  cursor = "22222222-2222-4222-8222-222222222222";
const row = {
  id,
  title: "Seguimiento",
  startsAt: "2027-02-01T00:00:00Z",
  deletedAt: "2026-12-01T00:00:00Z",
  restorableUntil: "2027-03-01T00:00:00Z",
  version: 2,
};
const status = (code: number) => new Response(null, { status: code });
const base = "/api/v1/appointments/deleted";
async function replay(
  key: keyof typeof traces,
  es: boolean,
  failure?: Response | Error,
) {
  const onUnauthorized = vi.fn(),
    onChanged = vi.fn();
  const locale = es ? "es-MX" : "en-US",
    t = deletedMessages[locale];
  const ui = await mount(() =>
    DeletedAppointments({
      session: { read: get, write } as Parameters<
        typeof DeletedAppointments
      >[0]["session"],
      locale,
      onUnauthorized,
      onChanged,
    }),
  );
  const list = Promise.withResolvers<Response>(),
    submission = Promise.withResolvers<Response>();
  for (const [action] of traces[key]) {
    switch (action) {
      case "load":
        get.mockReturnValueOnce(list.promise);
        await ui.press(t.load);
        expect(get).toHaveBeenCalledExactlyOnceWith(base);
        expect(ui.notice()).toEqual([t.loading]);
        break;
      case "failed":
        await act(async () =>
          failure instanceof Error
            ? list.reject(failure)
            : list.resolve(failure!),
        );
        expect(ui.notice()).toEqual([t.error]);
        expect(
          ui.buttons().filter((b) => text(b.children) === t.restore),
        ).toHaveLength(0);
        break;
      case "expired":
        await act(async () => list.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "none":
        await act(async () =>
          list.resolve(Response.json({ items: [], nextCursor: null })),
        );
        expect(ui.contents()).toContain(t.empty);
        break;
      case "first":
        await act(async () =>
          list.resolve(Response.json({ items: [row], nextCursor: cursor })),
        );
        expect(ui.contents()).toContain(row.title);
        expect(
          ui.buttons().filter((b) => text(b.children) === t.restore),
        ).toHaveLength(1);
        break;
      case "more":
        get.mockResolvedValueOnce(
          Response.json({
            items: [{ ...row, id: cursor, title: "Otra", startsAt: "bad" }],
            nextCursor: null,
          }),
        );
        await ui.press(t.more);
        expect(get).toHaveBeenLastCalledWith(base + "/page/" + cursor);
        expect(
          ui.buttons().filter((b) => text(b.children) === t.restore),
        ).toHaveLength(2);
        expect(ui.contents()).toContain("—");
        break;
      case "select":
        await ui.press(t.restore);
        expect(ui.contents()).toContain(t.warning);
        expect(ui.button(t.restore)?.disabled).toBe(true);
        expect(write).not.toHaveBeenCalled();
        break;
      case "back":
        await ui.press(t.back);
        expect(ui.button(t.confirm)).toBeUndefined();
        expect(write).not.toHaveBeenCalled();
        break;
      case "noKey":
        vi.stubGlobal("crypto", undefined);
        await ui.press(t.confirm);
        expect(ui.notice()).toEqual([t.unavailableKey]);
        expect(write).not.toHaveBeenCalled();
        break;
      case "confirm":
        write.mockReturnValueOnce(submission.promise);
        await ui.press(t.confirm);
        expect(write).toHaveBeenCalledExactlyOnceWith(
          "/api/v1/appointments/" + id + "/restore",
          {
            confirmed: true,
            baseVersion: 2,
            requestKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
          },
        );
        expect(ui.button(t.load)?.disabled).toBe(true);
        break;
      case "denied":
        await act(async () => submission.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "refusal":
        await act(async () => submission.resolve(failure as Response));
        expect(ui.notice()).toEqual([t.conflict]);
        expect(ui.button(t.retry)).toBeUndefined();
        expect(ui.button(t.load)?.disabled).toBe(false);
        break;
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
        expect(ui.button(t.load)?.disabled).toBe(true);
        expect(onChanged).not.toHaveBeenCalled();
        break;
      case "success":
      case "retry": {
        const receipt = Response.json({ version: 3 });
        if (action === "retry") {
          write.mockResolvedValueOnce(receipt);
          await ui.press(t.retry);
          expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
        } else await act(async () => submission.resolve(receipt));
        expect(onChanged).toHaveBeenCalledOnce();
        expect(ui.notice()).toEqual([t.success]);
        expect(ui.button(t.load)?.disabled).toBe(false);
        expect(
          ui.buttons().filter((b) => text(b.children) === t.restore),
        ).toHaveLength(0);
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
  const name = es ? "es " : "en ";
  for (const key of [
    "Expired",
    "Empty",
    "Back",
    "NoKey",
    "Denied",
    "Saved",
  ] as const)
    it(name + key, () => replay(key, es));
  for (const code of [400, 404, 409, 412])
    it(name + code, () => replay("Conflict", es, status(code)));
  for (const [i, failure] of [
    status(503),
    status(500),
    new Error("timeout"),
    Response.json({ version: 2 }),
    Response.json({ version: 1.5 }),
  ].entries())
    it(name + "retry " + i, () => replay("Resolved", es, failure));
}
for (const [i, invalid] of [
  { items: null },
  { nextCursor: 4 },
  { nextCursor: "bad" },
  ...[
    { id: 2 },
    { id: "bad" },
    { title: 2 },
    { startsAt: null },
    { deletedAt: null },
    { restorableUntil: null },
    { version: 1.5 },
    { version: 0 },
  ].map((v) => ({ items: [{ ...row, ...v }] })),
].entries())
  it("invalid deleted page " + i, () =>
    replay(
      "Error",
      false,
      Response.json({ items: [], nextCursor: null, ...invalid }),
    ),
  );
it("load unavailable", () => replay("Error", false, status(503)));
it("load timeout", () => replay("Error", false, new Error("timeout")));
