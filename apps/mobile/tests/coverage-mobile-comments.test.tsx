import { act, mount, text as label } from "./coverage-mobile-controls";

import { it, expect, vi } from "vitest";

import { Comments } from "../src/Comments";
import { commentsMessages } from "../src/comments-messages";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/comments.json";

const get = vi.fn(),
  write = vi.fn();
const appointmentId = "11111111-1111-4111-8111-111111111111";
const authorId = "22222222-2222-4222-8222-222222222222";
const id = "33333333-3333-4333-8333-333333333333";
const cursor = "44444444-4444-4444-8444-444444444444";
const row = {
  id,
  authorId,
  text: "Primera nota",
  createdAt: "2026-01-01T12:00:00Z",
  updatedAt: "2026-01-02T12:00:00Z",
  version: 2,
};
const page = { items: [row], nextCursor: cursor };
const status = (code: number) => new Response(null, { status: code });
type Variant = {
  mode?: "create" | "edit" | "delete";
  failure?: Response | Error;
  es?: boolean;
  text?: string;
  missingKey?: boolean;
  appointmentVersion?: number;
};
async function replay(
  key: keyof typeof traces,
  {
    mode = "create",
    failure,
    es = false,
    text = "Nota nueva",
    missingKey = false,
    appointmentVersion = 4,
  }: Variant = {},
) {
  const onUnauthorized = vi.fn(),
    onScopeLost = vi.fn();
  const locale = es ? "es-MX" : "en-US",
    t = commentsMessages[locale];
  const ui = await mount(() =>
    Comments({
      session: { read: get, write } as Parameters<
        typeof Comments
      >[0]["session"],
      locale,
      appointmentId,
      appointmentVersion,
      onUnauthorized,
      onScopeLost,
    }),
  );
  const review = async () => {
    const control = ui
      .buttons()
      .filter((b) => label(b.children) === t[mode])
      .at(-1)!;
    expect(control.disabled).not.toBe(true);
    await act(async () => control.onPress!());
  };
  const base = "/api/v1/appointments/" + appointmentId + "/comments";
  const list = Promise.withResolvers<Response>(),
    submission = Promise.withResolvers<Response>();
  const success = () =>
    Response.json(
      { id, version: mode === "create" ? 1 : 3 },
      { status: mode === "create" ? 201 : 200 },
    );
  for (const [action] of traces[key]) {
    switch (action) {
      case "load":
        get.mockReturnValueOnce(list.promise);
        await ui.press(t.load);
        expect(get).toHaveBeenCalledExactlyOnceWith(base);
        expect(ui.notice()).toEqual([t.loading]);
        break;
      case "fail":
      case "deny":
        await act(async () =>
          failure instanceof Error
            ? list.reject(failure)
            : list.resolve(failure!),
        );
        if (action === "fail") expect(ui.notice()).toEqual([t.error]);
        else if ((failure as Response).status === 401)
          expect(onUnauthorized).toHaveBeenCalledOnce();
        else expect(onScopeLost).toHaveBeenCalledOnce();
        expect(
          ui.buttons().filter((b) => label(b.children) === t.edit),
        ).toHaveLength(0);
        break;
      case "empty":
        await act(async () =>
          list.resolve(Response.json({ items: [], nextCursor: null })),
        );
        expect(ui.contents()).toContain(t.empty);
        break;
      case "first":
        await act(async () => list.resolve(Response.json(page)));
        expect(
          ui.buttons().filter((b) => label(b.children) === t.edit),
        ).toHaveLength(1);
        expect(ui.contents()).toContain(row.text);
        expect(ui.contents()).toContain(authorId);
        break;
      case "more":
        get.mockResolvedValueOnce(
          Response.json({
            items: [
              { ...row, id: cursor, updatedAt: "bad", text: "Otra nota" },
            ],
            nextCursor: null,
          }),
        );
        await ui.press(t.more);
        expect(get).toHaveBeenLastCalledWith(base + "/page/" + cursor);
        expect(ui.contents()).toContain("—");
        expect(
          ui.buttons().filter((b) => label(b.children) === t.edit),
        ).toHaveLength(2);
        expect(ui.button(t.more)).toBeUndefined();
        break;
      case "select":
        if (mode !== "create") await review();
        if (mode === "delete") expect(ui.tags("TextInput")).toHaveLength(0);
        else {
          expect(ui.tags("TextInput")[0].value).toBe(
            mode === "edit" ? row.text : "",
          );
          await ui.change(t.text, text);
        }
        expect(write).not.toHaveBeenCalled();
        break;
      case "abandon":
        await ui.press(t.back);
        expect(ui.tags("TextInput")[0].value).toBe("");
        expect(ui.button(t.create)).toBeDefined();
        break;
      case "reject":
        if (missingKey) vi.stubGlobal("crypto", undefined);
        await review();
        expect(ui.notice()).toEqual([missingKey ? t.noKey : t.invalid]);
        expect(write).not.toHaveBeenCalled();
        break;
      case "review":
        await review();
        expect(
          ui.buttons().filter((b) => label(b.children) === t.edit),
        ).toHaveLength(0);
        expect(ui.contents()).toContain(
          mode === "delete" ? t.deleteWarning : t.warning,
        );
        expect(ui.contents()).toContain(mode === "delete" ? row.text : text);
        expect(write).not.toHaveBeenCalled();
        break;
      case "back":
        await ui.press(t.back);
        expect(ui.button(t.confirm)).toBeUndefined();
        expect(ui.button(t[mode])).toBeDefined();
        expect(write).not.toHaveBeenCalled();
        break;
      case "send":
        write.mockReturnValueOnce(submission.promise);
        await ui.press(t.confirm);
        expect(ui.button(t.confirm)?.disabled).toBe(true);
        expect(write).toHaveBeenCalledExactlyOnceWith(
          base + (mode === "create" ? "" : "/" + id + "/" + mode),
          {
            requestKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
            appointmentVersion,
            ...(mode === "create" ? {} : { commentVersion: 2 }),
            ...(mode === "delete" ? { confirmed: true } : { text }),
          },
        );
        break;
      case "expired":
        await act(async () => submission.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "refuse": {
        const response = failure as Response;
        await act(async () => submission.resolve(response));
        if ([403, 404, 412].includes(response.status)) {
          expect(onScopeLost).toHaveBeenCalledOnce();
          expect(ui.tags("TextInput")[0].value).toBe("");
        } else
          expect(ui.notice()).toEqual([
            response.status === 400 ? t.invalid : t.conflict,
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
        expect(ui.contents()).toContain(t.locked);
        expect(ui.button(t.load)?.disabled).toBe(true);
        break;
      case "retry":
      case "accepted":
        if (action === "retry") {
          write.mockResolvedValueOnce(success());
          await ui.press(t.retry);
          expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
        } else await act(async () => submission.resolve(success()));
        expect(ui.notice()).toEqual([t.success]);
        expect(ui.tags("TextInput")[0].value).toBe("");
        expect(ui.button(t.load)?.disabled).toBe(false);
        break;
      default:
        throw Error(action);
    }
  }
}
for (const es of [true, false]) {
  const name = es ? "es " : "en ";
  for (const key of ["Empty", "Paged", "Expired"] as const)
    it(name + key, () => replay(key, { es }));
  for (const code of [401, 403, 404])
    it(name + "list denied " + code, () =>
      replay("Denied", { es, failure: status(code) }),
    );
  for (const mode of ["create", "edit", "delete"] as const) {
    for (const key of ["Back", "Saved"] as const)
      it(name + mode + key, () => replay(key, { es, mode }));
    if (mode !== "create")
      it(name + mode + " abandon", () => replay("Aborted", { es, mode }));
    for (const code of [400, 403, 404, 409, 412])
      it(name + mode + " refusal " + code, () =>
        replay("Refused", { mode, es, failure: status(code) }),
      );
    for (const [i, failure] of [
      status(500),
      status(503),
      new Error("timeout"),
      Response.json({ id, version: 2 }),
      Response.json({ id: "bad", version: 1 }),
      Response.json({ id: 1, version: 1 }),
      ...(mode === "create" ? [] : [Response.json({ id: cursor, version: 3 })]),
    ].entries())
      it(name + mode + " retry " + i, () =>
        replay("Resolved", { mode, es, failure }),
      );
  }
}
for (const [i, invalid] of [
  { missingKey: true },
  { text: " " },
  { text: "x".repeat(4097) },
  { appointmentVersion: 0 },
  { appointmentVersion: 1.5 },
].entries())
  it("invalid draft " + i, () => replay("Invalid", invalid));
for (const [i, invalid] of [
  { items: null },
  { nextCursor: 5 },
  { nextCursor: "bad" },
  ...[
    { id: 1 },
    { id: "bad" },
    { authorId: null },
    { authorId: "bad" },
    { text: false },
    { version: 0 },
    { version: 0.5 },
    { createdAt: 1 },
    { updatedAt: 1 },
  ].map((p) => ({ items: [{ ...row, ...p }] })),
].entries())
  it("invalid comments page " + i, () =>
    replay("Error", { failure: Response.json({ ...page, ...invalid }) }),
  );
it("list unavailable", () => replay("Error", { failure: status(503) }));
it("list timeout", () => replay("Error", { failure: new Error("timeout") }));
