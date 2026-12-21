import { act, mount, text } from "./coverage-mobile-controls";

import { it, expect, vi } from "vitest";

import { CustomModalityHistory } from "../src/CustomModalityHistory";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/retired.json";

const get = vi.fn();
const id = "11111111-1111-4111-8111-111111111111";
const occurredAt = "2026-01-01T12:00:00Z";
const retired = { id, name: "Taller", retiredAt: occurredAt };
const event = {
  version: 3,
  actorId: "actor-1",
  operation: "RETIRE",
  occurredAt,
  name: "Taller",
};
const base = "/api/v1/custom-modalities/me/";
const status = (code: number) => new Response(null, { status: code });
async function replay(
  key: keyof typeof traces,
  es: boolean,
  failure?: Response,
) {
  const onUnauthorized = vi.fn();
  const ui = await mount(() =>
    CustomModalityHistory({
      session: { read: get } as Parameters<
        typeof CustomModalityHistory
      >[0]["session"],
      locale: es ? "es-MX" : "en-US",
      onUnauthorized,
    }),
  );
  const load = es ? "Consultar retiradas" : "Load retired",
    identifier = es ? "Identificador" : "Identifier",
    history = es ? "Consultar historial" : "Load history",
    more = es ? "Cargar más" : "Load more";
  const rows = () =>
    ui.tags("Text").filter((p) => /^(Taller|Visita) · /.test(text(p.children)));
  const list = Promise.withResolvers<Response>(),
    data = Promise.withResolvers<Response>();
  for (const [action] of traces[key]) {
    switch (action) {
      case "load":
        get.mockReturnValueOnce(list.promise);
        await ui.press(load);
        expect(get).toHaveBeenCalledExactlyOnceWith(base + "retired");
        expect(ui.field(identifier)).toMatchObject({ editable: false });
        break;
      case "fail":
      case "bad":
        await act(async () =>
          (action === "fail" ? list : data).resolve(failure!),
        );
        expect(ui.notice()[0]).toContain(
          es ? "No se pudo consultar" : "Could not load history",
        );
        expect(ui.button(more)).toBeUndefined();
        break;
      case "deny":
      case "expired":
        await act(async () =>
          (action === "deny" ? list : data).resolve(status(401)),
        );
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "none":
        await act(async () =>
          list.resolve(Response.json({ items: [], nextCursor: null })),
        );
        expect(ui.contents()).toContain(
          es ? "No hay modalidades retiradas" : "No retired modalities",
        );
        break;
      case "first":
        await act(async () =>
          list.resolve(Response.json({ items: [retired], nextCursor: "a/b" })),
        );
        expect(
          ui.buttons().find((b) => text(b.children).startsWith("Taller · ")),
        ).toBeDefined();
        break;
      case "more":
        get.mockResolvedValueOnce(
          Response.json({
            items: [{ ...retired, id: "other", name: "Visita" }],
            nextCursor: null,
          }),
        );
        await ui.press(es ? "Más retiradas" : "More retired");
        expect(get).toHaveBeenLastCalledWith(base + "retired/page/a%2Fb");
        expect(rows()).toHaveLength(2);
        break;
      case "choose":
        get.mockReturnValueOnce(data.promise);
        await ui.press(text(rows()[0].children));
        expect(get).toHaveBeenLastCalledWith(base + id + "/history");
        expect(ui.field(identifier).value).toBe(id);
        break;
      case "history":
        await act(async () =>
          data.resolve(Response.json({ items: [event], nextCursor: 2 })),
        );
        expect(ui.contents()).toContain("RETIRE");
        expect(ui.contents()).toContain(event.actorId);
        break;
      case "older":
        get.mockResolvedValueOnce(
          Response.json({
            items: [{ ...event, version: 2, operation: "EDIT" }],
            nextCursor: null,
          }),
        );
        await ui.press(more);
        expect(get).toHaveBeenLastCalledWith(base + id + "/history/page/2");
        expect(ui.contents()).toContain("EDIT");
        expect(rows()).toHaveLength(4);
        break;
      case "change":
        await ui.change(identifier, " ");
        await ui.press(history);
        expect(get).toHaveBeenCalledTimes(4);
        expect(ui.contents()).not.toContain(event.actorId);
        expect(rows()).toHaveLength(2);
        break;
      case "manual":
        await ui.change(identifier, " other/id ");
        get.mockResolvedValueOnce(
          Response.json({
            items: [{ ...event, name: "Visita", actorId: "actor-2" }],
            nextCursor: null,
          }),
        );
        await ui.press(history);
        expect(get).toHaveBeenLastCalledWith(base + "other%2Fid/history");
        expect(ui.contents()).toContain("actor-2");
        break;
      default:
        throw Error(action);
    }
  }
}
for (const es of [true, false]) {
  const name = es ? "es " : "en ";
  for (const key of ["Expired", "Empty", "Denied", "Manual"] as const)
    it(name + key, () => replay(key, es));
  for (const key of ["Bad", "Error"] as const)
    it(name + key, () => replay(key, es, status(503)));
}
for (const [i, invalid] of [
  { items: null },
  { nextCursor: 3 },
  ...[{ id: 1 }, { name: null }, { retiredAt: 1 }, { retiredAt: "bad" }].map(
    (p) => ({ items: [{ ...retired, ...p }] }),
  ),
].entries())
  it("invalid retired " + i, () =>
    replay(
      "Error",
      false,
      Response.json({ items: [], nextCursor: null, ...invalid }),
    ),
  );
for (const [i, invalid] of [
  { items: null },
  { nextCursor: "bad" },
  ...[
    { version: 1.5 },
    { actorId: 2 },
    { name: 2 },
    { operation: null },
    { occurredAt: 1 },
    { occurredAt: "bad" },
  ].map((p) => ({ items: [{ ...event, ...p }] })),
].entries())
  it("invalid history " + i, () =>
    replay(
      "Bad",
      false,
      Response.json({ items: [], nextCursor: null, ...invalid }),
    ),
  );
