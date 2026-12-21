import { act } from "react";
import { it, expect, vi } from "vitest";
import { mount } from "./coverage-web-controls";
import { SelectAssignedForRequest } from "../src/SelectAssignedForRequest";
import { getWithSession } from "../src/http";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/assigned.json";
vi.mock("../src/http", () => ({ getWithSession: vi.fn() }));
const get = vi.mocked(getWithSession);
const id = "11111111-1111-4111-8111-111111111111";
const ownerId = "22222222-2222-4222-8222-222222222222";
const cursor = "33333333-3333-4333-8333-333333333333";
const assignmentId = "44444444-4444-4444-8444-444444444444";
const link = { id, ownerId, role: "ASSISTANT" };
const row = { id, ownerId, assignmentId, version: 2, title: "Consulta" };
const base = "/api/v1/assigned-appointments/owner/" + ownerId;
const status = (code: number) => new Response(null, { status: code });
async function replay(
  key: keyof typeof traces,
  es: boolean,
  failure?: Response,
) {
  const onUnauthorized = vi.fn(),
    onSelect = vi.fn();
  const ui = await mount(() =>
    SelectAssignedForRequest({
      locale: es ? "es-MX" : "en-US",
      onUnauthorized,
      onSelect,
    }),
  );
  const load = es ? "Cargar propietarios" : "Load owners",
    more = es ? "Más propietarios" : "More owners",
    next = es ? "Más citas asignadas" : "More assigned appointments";
  const list = Promise.withResolvers<Response>(),
    data = Promise.withResolvers<Response>();
  for (const [action] of traces[key]) {
    switch (action) {
      case "load":
        get.mockReturnValueOnce(list.promise);
        await ui.press(load);
        expect(get).toHaveBeenCalledExactlyOnceWith("/api/v1/assistant-links/");
        expect(ui.button(load)?.disabled).toBe(true);
        break;
      case "fail":
      case "bad":
        await act(async () =>
          (action === "fail" ? list : data).resolve(failure!),
        );
        expect(ui.notice()[0]).toContain(
          es ? "No se pudieron cargar" : "Could not load assignments",
        );
        expect(ui.button(next)).toBeUndefined();
        break;
      case "deny":
      case "expired":
        await act(async () =>
          (action === "deny" ? list : data).resolve(status(401)),
        );
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "first":
        await act(async () =>
          list.resolve(
            Response.json({
              items: [link, { id: cursor, role: "OWNER", ownerId: id }],
              nextCursor: cursor,
            }),
          ),
        );
        expect(ui.button(ownerId)).toBeDefined();
        expect(ui.button(id)).toBeUndefined();
        break;
      case "more":
        get.mockResolvedValueOnce(
          Response.json({
            items: [{ ...link, id: assignmentId, ownerId: cursor }],
            nextCursor: null,
          }),
        );
        await ui.press(more);
        expect(get).toHaveBeenLastCalledWith(
          "/api/v1/assistant-links/page/" + cursor,
        );
        expect(ui.button(cursor)).toBeDefined();
        break;
      case "choose":
        get.mockReturnValueOnce(data.promise);
        await ui.press(ownerId);
        expect(get).toHaveBeenLastCalledWith(base);
        expect(ui.button(ownerId)?.disabled).toBe(true);
        break;
      case "received":
        await act(async () =>
          data.resolve(Response.json({ items: [row], nextCursor: cursor })),
        );
        expect(ui.contents()).toContain(row.title);
        expect(ui.button(next)).toBeDefined();
        break;
      case "older":
        get.mockResolvedValueOnce(
          Response.json({
            items: [{ ...row, id: cursor, assignmentId: id, title: "Otra" }],
            nextCursor: null,
          }),
        );
        await ui.press(next);
        expect(get).toHaveBeenLastCalledWith(base + "/page/" + cursor);
        expect(ui.contents()).toContain("Otra");
        expect(ui.button(next)).toBeUndefined();
        break;
      case "select":
        await ui.press("Consulta · " + assignmentId);
        expect(onSelect).toHaveBeenCalledExactlyOnceWith({
          appointmentId: id,
          assignmentId,
          version: 2,
        });
        break;
      case "change":
        get.mockResolvedValueOnce(
          Response.json({ items: [], nextCursor: null }),
        );
        await ui.press(load);
        expect(ui.contents()).not.toContain(row.title);
        expect(ui.button(ownerId)).toBeUndefined();
        break;
      default:
        throw Error(action);
    }
  }
  if (key !== "Selected") expect(onSelect).not.toHaveBeenCalled();
}
for (const es of [true, false]) {
  const name = es ? "es " : "en ";
  for (const key of ["Expired", "Denied", "Selected", "Cleared"] as const)
    it(name + key, () => replay(key, es));
  for (const key of ["Bad", "Error"] as const)
    it(name + key, () => replay(key, es, status(503)));
}
for (const assigned of [true, false]) {
  const invalidRows = [
    { id: 2 },
    { id: "bad" },
    ...(assigned
      ? [
          { assignmentId: 3 },
          { assignmentId: "bad" },
          { ownerId: cursor },
          { version: 1.5 },
          { version: 0 },
          { title: null },
        ]
      : [{ ownerId: 3 }, { ownerId: "bad" }, { role: "UNKNOWN" }]),
  ];
  for (const [i, invalid] of [
    { items: null },
    { nextCursor: 2 },
    { nextCursor: "bad" },
    ...invalidRows.map((v) => ({
      items: [{ ...(assigned ? row : link), ...v }],
    })),
  ].entries())
    it((assigned ? "appointments" : "owners") + " malformed " + i, () =>
      replay(
        assigned ? "Bad" : "Error",
        false,
        Response.json({ items: [], nextCursor: null, ...invalid }),
      ),
    );
}
