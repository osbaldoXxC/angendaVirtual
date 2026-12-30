import { act } from "react";
import { it, expect, vi } from "vitest";
import { mount } from "./coverage-web-controls";
import { MyReminders } from "../src/MyReminders";
const uid = (i: number) => String(i).repeat(8) + "-1111-4111-8111-111111111111";
import { getWithSession, post } from "../src/http";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/reminders.json";
vi.mock("../src/http", () => ({ getWithSession: vi.fn(), post: vi.fn() }));
const get = vi.mocked(getWithSession),
  write = vi.mocked(post);
const item = {
  id: uid(1),
  appointmentId: uid(2),
  title: "visit-A",
  startsAt: "2026-01-03T10:30:00Z",
  dueAt: "2026-01-03T10:00:00Z",
  revision: 1,
};
const page = { items: [item], nextCursor: uid(3) };
const status = (code: number) => new Response(null, { status: code });
async function replay(
  key: keyof typeof traces,
  es: boolean,
  received: boolean,
  issue?: Response | Error,
) {
  const onUnauthorized = vi.fn();
  const owner = es ? "Filtrar por agenda" : "Filter by agenda";
  const load = es ? "Actualizar" : "Refresh";
  const cancel = es ? "Cancelar recordatorio" : "Cancel reminder";
  const confirm = es ? "Confirmar cancelación" : "Confirm cancellation";
  const back = es ? "Volver" : "Back";
  const retry = es ? "Reintentar" : "Retry";
  const base =
    "/api/v1/reminders/" +
    (received ? "received/owner/" + uid(4) + "" : "mine");
  const list = Promise.withResolvers<Response>();
  const next = Promise.withResolvers<Response>();
  get.mockImplementation(async (path) => {
    if (path === base) return list.promise;
    if (path === base + "/page/" + uid(3)) return next.promise;
    if (path === "/api/v1/assistant-links/")
      return Response.json({
        items: received
          ? [{ role: "ASSISTANT", ownerId: uid(4), alias: "Luna" }]
          : [],
        nextCursor: null,
      });
    if (received && path === "/api/v1/reminders/mine")
      return Response.json({ items: [], nextCursor: null });
    throw Error(path);
  });
  const ui = await mount(() =>
    MyReminders({
      locale: es ? "es-MX" : "en-US",
      onUnauthorized,
      onOpen: vi.fn(),
    }),
  );
  const menu = () => ui.tags("button").find((b) => "aria-expanded" in b);
  const send = Promise.withResolvers<Response>();
  async function doubleClick(label: string) {
    const b = ui.button(label)!;
    expect(b.disabled).toBe(false);
    await act(async () => {
      b.onClick!();
      b.onClick!();
    });
  }
  for (const [action] of traces[key]) {
    switch (action) {
      case "lookup":
        expect(get).toHaveBeenCalledWith(base);
        expect(ui.button(load)?.disabled).toBe(true);
        break;
      case "invalid":
        await act(async () => list.resolve(issue as Response));
        expect(ui.notice()[0]).toContain(
          es
            ? "No se pudieron cargar los recordatorios"
            : "Could not load reminders",
        );
        expect(ui.tags("li")).toHaveLength(0);
        expect(ui.button(load)?.disabled).toBe(false);
        break;
      case "expired":
        await act(async () => list.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "none":
        await act(async () =>
          list.resolve(Response.json({ items: [], nextCursor: null })),
        );
        expect(ui.contents()).toContain(
          es ? "No hay recordatorios pendientes." : "No pending reminders.",
        );
        break;
      case "first":
        await act(async () =>
          list.resolve(
            Response.json(
              key === "Cleared" ? { ...page, nextCursor: null } : page,
            ),
          ),
        );
        if (key === "Cleared") expect(ui.contents()).toContain("visit-A");
        else expect(get).toHaveBeenCalledWith(base + "/page/" + uid(3));
        break;
      case "ownerChange":
        await ui.change(owner, "mine");
        expect(ui.contents()).not.toContain("visit-A");
        expect(get).toHaveBeenCalledTimes(3);
        break;
      case "more":
        await act(async () =>
          next.resolve(
            Response.json({
              items: [{ ...item, id: uid(5), title: "visit-B" }],
              nextCursor: null,
            }),
          ),
        );
        expect(ui.contents()).toContain("visit-A");
        expect(!!menu()).toBe(!received);
        expect(ui.tags("li")).toHaveLength(2);

        expect(ui.contents()).toContain("visit-B");
        break;
      case "ask":
        await act(async () => menu()!.onClick!());
        await ui.press(cancel);
        expect(ui.button(load)?.disabled).toBe(true);
        expect(ui.button(confirm)).toBeDefined();
        expect(write).not.toHaveBeenCalled();
        break;
      case "back":
        await ui.press(back);
        expect(ui.button(confirm)).toBeUndefined();
        expect(menu()).toBeDefined();
        break;
      case "confirm":
        write.mockReturnValueOnce(send.promise);
        await doubleClick(confirm);
        expect(write).toHaveBeenCalledExactlyOnceWith(
          "/api/v1/reminders/cancel",
          { reminderId: item.id },
        );
        expect(ui.button(retry)?.disabled).toBe(true);
        expect(ui.button(back)).toBeUndefined();
        break;
      case "unavailable":
        await act(async () => send.resolve(issue as Response));
        expect(ui.notice()).toEqual([
          es
            ? "El recordatorio ya no está disponible."
            : "The reminder is no longer available.",
        ]);
        expect(ui.button(retry)).toBeUndefined();
        expect(ui.button(load)?.disabled).toBe(false);
        break;
      case "deny":
        await act(async () => send.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "uncertain":
        await act(async () =>
          issue instanceof Error ? send.reject(issue) : send.resolve(issue!),
        );
        expect(ui.notice()[0]).toContain(
          issue instanceof Error
            ? es
              ? "Resultado no confirmado"
              : "Result unconfirmed"
            : es
              ? "Cancelación no confirmada"
              : "Cancellation unconfirmed",
        );
        expect(ui.tags("li")).toHaveLength(2);
        expect(ui.button(back)).toBeUndefined();
        expect(ui.button(load)?.disabled).toBe(true);
        break;
      case "retry":
        write.mockResolvedValueOnce(status(204));
        await ui.press(retry);
        expect(write).toHaveBeenCalledTimes(2);
        expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
        break;
      case "done":
        expect(ui.notice()).toEqual([
          es ? "Recordatorio cancelado." : "Reminder cancelled.",
        ]);
        expect(ui.contents()).not.toContain("visit-A");
        expect(ui.contents()).toContain("visit-B");
        expect(ui.tags("li")).toHaveLength(1);
        break;
      default:
        throw Error(action);
    }
  }
  if (!["Expired", "Denied"].includes(key))
    expect(onUnauthorized).not.toHaveBeenCalled();
  if (!["Gone", "Denied", "Cancelled"].includes(key))
    expect(write).not.toHaveBeenCalled();
}
for (const es of [true, false]) {
  const lang = es ? "es" : "en";
  for (const received of [true, false]) {
    const label = lang + (received ? " assigned " : " own ");
    for (const key of ["Expired", "Empty", "Paged"] as const)
      it(label + key, () => replay(key, es, received));
    it(label + "failure", () => replay("Error", es, received, status(503)));
    if (es)
      for (const [i, invalid] of [
        { items: null },
        { nextCursor: 1 },
        ...[
          { id: false },
          { appointmentId: 3 },
          { dueAt: null },
          { dueAt: "bad" },
          { revision: 0.1 },
        ].map((value) => ({ items: [{ ...item, ...value }] })),
      ].entries())
        it(label + "invalid " + i, () =>
          replay("Error", es, received, Response.json({ ...page, ...invalid })),
        );
  }
  it(lang + " change owner", () => replay("Cleared", es, true));
  for (const key of ["Back", "Denied"] as const)
    it(lang + " cancel " + key, () => replay(key, es, false));
  for (const code of [400, 403, 404])
    it(lang + " unavailable " + code, () =>
      replay("Gone", es, false, status(code)),
    );
  it(lang + " retry after timeout", () =>
    replay("Cancelled", es, false, new Error("timeout")),
  );
  it(lang + " retry after server failure", () =>
    replay("Cancelled", es, false, status(503)),
  );
}

it("drops a revoked agenda even if access was lost after the first page", async () => {
  get
    .mockResolvedValueOnce(Response.json({ items: [item], nextCursor: null }))
    .mockResolvedValueOnce(
      Response.json({
        items: [{ role: "ASSISTANT", ownerId: uid(4), alias: "Luna" }],
        nextCursor: null,
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        items: [{ ...item, id: uid(5), title: "Private" }],
        nextCursor: uid(3),
      }),
    )
    .mockResolvedValueOnce(status(404));
  const ui = await mount(() =>
    MyReminders({ locale: "es-MX", onUnauthorized: vi.fn(), onOpen: vi.fn() }),
  );
  expect(get).toHaveBeenCalledTimes(4);
  expect(ui.contents()).toContain("visit-A");
  expect(ui.contents()).not.toContain("Private");
  expect(ui.contents()).not.toContain("Luna");
});
