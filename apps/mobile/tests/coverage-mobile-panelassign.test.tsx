import { act, mount, text } from "./coverage-mobile-controls";

import { it, expect, vi } from "vitest";

import { AssignmentPanel } from "../src/AssignmentPanel";
import { acknowledgmentMessages } from "../src/acknowledgment-messages";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/panelassign.json";

const get = vi.fn(),
  write = vi.fn();
const appointmentId = "11111111-1111-4111-8111-111111111111",
  assigneeId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  cursor = "33333333-3333-4333-8333-333333333333",
  id = "44444444-4444-4444-8444-444444444444";
const at = "2026-01-01T12:00:00Z";
const row = {
  id,
  assigneeId,
  acknowledgment: "pending",
  acknowledgedAt: null,
  completedAt: null,
};
const status = (code: number) => new Response(null, { status: code });
const base = "/api/v1/appointments/" + appointmentId + "/assignments";
type Mode = "acknowledge" | "complete" | "remove";
async function replay(
  key: keyof typeof traces,
  es: boolean,
  mode: Mode = "acknowledge",
  failure?: Response | Error,
) {
  const onUnauthorized = vi.fn(),
    onChanged = vi.fn();
  const locale = es ? "es-MX" : "en-US",
    t = acknowledgmentMessages[locale];
  const ui = await mount(() =>
    AssignmentPanel({
      session: { read: get, write } as Parameters<
        typeof AssignmentPanel
      >[0]["session"],
      locale,
      onUnauthorized,
      onChanged,
    }),
  );
  const remove = mode === "remove",
    complete = mode === "complete";
  const item = complete
    ? { ...row, acknowledgment: "acknowledged", acknowledgedAt: at }
    : row;
  const confirm = remove
    ? t.confirmRemove
    : complete
      ? t.confirmComplete
      : t.confirm;
  const list = Promise.withResolvers<Response>(),
    submission = Promise.withResolvers<Response>();
  for (const [action] of traces[key]) {
    switch (action) {
      case "enter":
        await ui.change(
          t.appointment,
          key === "Invalid" ? "bad" : appointmentId,
        );
        expect(get).not.toHaveBeenCalled();
        break;
      case "invalid":
        await ui.press(t.load);
        expect(get).not.toHaveBeenCalled();
        expect(ui.notice()).toEqual([t.error]);
        break;
      case "load":
        get.mockReturnValueOnce(list.promise);
        await ui.press(t.load);
        expect(get).toHaveBeenCalledExactlyOnceWith(base);
        expect(ui.notice()).toEqual([t.loading]);
        break;
      case "expired":
      case "deny":
        await act(async () =>
          (action === "expired" ? list : submission).resolve(status(401)),
        );
        expect(onUnauthorized).toHaveBeenCalledOnce();
        expect(
          ui
            .tags("Text")
            .filter(
              (p) => p.selectable && text(p.children).startsWith(t.person),
            ),
        ).toHaveLength(0);
        break;
      case "error":
        await act(async () =>
          failure instanceof Error
            ? list.reject(failure)
            : list.resolve(failure!),
        );
        expect(ui.notice()).toEqual([t.error]);
        expect(
          ui
            .tags("Text")
            .filter(
              (p) => p.selectable && text(p.children).startsWith(t.person),
            ),
        ).toHaveLength(0);
        break;
      case "empty":
        await act(async () =>
          list.resolve(
            Response.json({ revision: 2, items: [], nextCursor: null }),
          ),
        );
        expect(ui.contents()).toContain(t.empty);
        break;
      case "first":
        await act(async () =>
          list.resolve(
            Response.json({ items: [item], revision: 2, nextCursor: cursor }),
          ),
        );
        expect(
          ui
            .tags("Text")
            .filter(
              (p) => p.selectable && text(p.children).startsWith(t.person),
            ),
        ).toHaveLength(1);
        expect(ui.contents()).toContain(assigneeId);
        break;
      case "more":
      case "stale":
        get.mockResolvedValueOnce(
          Response.json({
            revision: action === "stale" ? 3 : 2,
            items: [
              {
                ...item,
                id: cursor,
                completedAt: at,
                acknowledgment: "acknowledged",
                acknowledgedAt: at,
              },
            ],
            nextCursor: null,
          }),
        );
        await ui.press(t.more);
        expect(get).toHaveBeenLastCalledWith(base + "/page/" + cursor);
        if (action === "stale") {
          expect(ui.notice()).toEqual([t.error]);
          expect(
            ui
              .tags("Text")
              .filter(
                (p) => p.selectable && text(p.children).startsWith(t.person),
              ),
          ).toHaveLength(0);
        } else {
          expect(
            ui
              .tags("Text")
              .filter(
                (p) => p.selectable && text(p.children).startsWith(t.person),
              ),
          ).toHaveLength(2);
          expect(ui.contents()).toContain(t.completed);
        }
        break;
      case "noKey":
        vi.stubGlobal("crypto", undefined);
        await ui.press(t.remove);
        expect(ui.notice()).toEqual([t.noKey]);
        expect(write).not.toHaveBeenCalled();
        break;
      case "choose":
        await ui.press(
          remove ? t.remove : complete ? t.completeOwn : t.acknowledge,
        );
        expect(ui.button(confirm)).toBeDefined();
        expect(ui.button(t.load)?.disabled).toBe(true);
        expect(write).not.toHaveBeenCalled();
        break;
      case "back":
        await ui.press(t.back);
        expect(ui.button(t.load)?.disabled).toBe(false);
        expect(write).not.toHaveBeenCalled();
        break;
      case "confirm":
        write.mockReturnValueOnce(submission.promise);
        await ui.press(confirm);
        expect(write).toHaveBeenCalledExactlyOnceWith(
          remove
            ? base + "/" + id + "/remove"
            : "/api/v1/assignments/" + id + "/" + mode,
          remove
            ? {
                baseVersion: 2,
                confirmed: true,
                requestKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
              }
            : { revision: 2, ...(complete ? { confirmed: true } : {}) },
        );
        expect(ui.button(confirm)?.disabled).toBe(true);
        break;
      case "conflict":
        await act(async () => submission.resolve(failure as Response));
        expect(ui.notice()).toEqual([t.conflict]);
        expect(
          ui
            .tags("Text")
            .filter(
              (p) => p.selectable && text(p.children).startsWith(t.person),
            ),
        ).toHaveLength(0);
        expect(ui.button(t.retryAction)).toBeUndefined();
        break;
      case "uncertain": {
        await act(async () =>
          failure instanceof Error
            ? submission.reject(failure)
            : submission.resolve(failure!),
        );
        const blocked = failure instanceof Response && failure.status === 503;
        expect(ui.notice()).toEqual([
          remove
            ? blocked
              ? t.removeBlocked
              : t.removeUncertain
            : complete
              ? blocked
                ? t.completionBlocked
                : t.completionUncertain
              : blocked
                ? t.blocked
                : t.uncertain,
        ]);
        expect(onChanged).not.toHaveBeenCalled();
        expect(ui.button(t.load)?.disabled).toBe(true);
        break;
      }
      case "success":
      case "retry": {
        const receipt = Response.json(
          remove
            ? { version: 3 }
            : complete
              ? { revision: 2, completedAt: at, appointmentCompleted: es }
              : { revision: 2, acknowledgedAt: at },
        );
        if (remove)
          get.mockResolvedValueOnce(
            Response.json({ revision: 3, items: [], nextCursor: null }),
          );
        if (action === "retry") {
          write.mockResolvedValueOnce(receipt);
          await ui.press(t.retryAction);
          expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
        } else await act(async () => submission.resolve(receipt));
        expect(ui.notice()).toEqual([
          remove
            ? t.removeSuccess
            : complete
              ? es
                ? t.allComplete
                : t.ownComplete
              : t.success,
        ]);
        expect(
          ui
            .tags("Text")
            .filter(
              (p) => p.selectable && text(p.children).startsWith(t.person),
            ),
        ).toHaveLength(0);
        if (remove) {
          expect(onChanged).toHaveBeenCalledOnce();
          expect(get.mock.calls).toEqual([[base], [base]]);
        } else expect(onChanged).not.toHaveBeenCalled();
        break;
      }
      default:
        throw Error(action);
    }
  }
}
for (const es of [true, false]) {
  const lang = es ? "es " : "en ";
  for (const key of [
    "Invalid",
    "Expired",
    "Empty",
    "Stale",
    "Paged",
    "NoKey",
  ] as const)
    it(lang + key, () => replay(key, es));
  for (const mode of ["remove", "acknowledge", "complete"] as const) {
    const name = lang + mode + " ";
    for (const key of ["Back", "Denied", "Done"] as const)
      it(name + key, () => replay(key, es, mode));
    for (const code of [400, 404, 409, 412])
      it(name + code, () => replay("Conflict", es, mode, status(code)));
    const wrong =
      mode === "remove"
        ? [{ version: 2 }, { version: 1.5 }]
        : mode === "acknowledge"
          ? [{ revision: 3 }, { revision: 2, acknowledgedAt: null }]
          : [
              { revision: 2, completedAt: null },
              { revision: 2, completedAt: at, appointmentCompleted: 1 },
            ];
    for (const [i, failure] of [
      status(503),
      status(500),
      new Error("timeout"),
      ...wrong.map((x) => Response.json(x)),
    ].entries())
      it(name + "retry " + i, () => replay("Resolved", es, mode, failure));
  }
}
for (const [i, invalid] of [
  { items: null },
  { revision: 0 },
  { revision: 1.5 },
  { nextCursor: 3 },
  { nextCursor: "bad" },
  ...[
    { id: 1 },
    { id: "bad" },
    { assigneeId: 1 },
    { assigneeId: "bad" },
    { acknowledgment: "other" },
    { acknowledgedAt: 1 },
    { completedAt: 2 },
  ].map((v) => ({ items: [{ ...row, ...v }] })),
].entries())
  it("invalid assignment " + i, () =>
    replay(
      "Error",
      false,
      "remove",
      Response.json({ items: [], nextCursor: null, revision: 2, ...invalid }),
    ),
  );
it("list failure", () => replay("Error", false, "remove", status(503)));
it("list timeout", () =>
  replay("Error", false, "remove", new Error("timeout")));
