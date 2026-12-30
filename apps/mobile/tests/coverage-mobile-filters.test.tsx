import { act, mount } from "./coverage-mobile-controls";
import { useState } from "react";
import { it, expect, vi } from "vitest";

import { AssigneeFilter } from "../src/AssigneeFilter";
import { CategoryFilter } from "../src/CategoryFilter";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/filters.json";

const get = vi.fn();
const id = "11111111-1111-4111-8111-111111111111";
const cursor = "22222222-2222-4222-8222-222222222222";
const owner = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const assistantId = "44444444-4444-4444-8444-444444444444";
const category = { id, name: "Salud", color: "#ff0000" };
const link = { id, role: "OWNER", assistantId };
const ignored = { id: owner, role: "ASSISTANT", assistantId: cursor };
const status = (code: number) => new Response(null, { status: code });
async function replay(
  key: keyof typeof traces,
  assignee: boolean,
  es: boolean,
  failure?: Response,
  identity = false,
) {
  const onUnauthorized = vi.fn(),
    notify = vi.fn();
  const component = assignee ? AssigneeFilter : CategoryFilter;
  const session = { read: get } as Parameters<
    typeof AssigneeFilter
  >[0]["session"];
  const ui = await mount(() => {
    const [selected, setSelected] = useState("");
    return component({
      session,
      locale: es ? "es-MX" : "en-US",
      selected,
      onChange(value) {
        notify(value);
        setSelected(value);
      },
      disabled: false,
      onUnauthorized,
    });
  });
  const load = assignee
    ? es
      ? "Cargar responsables disponibles"
      : "Load available assignees"
    : es
      ? "Cargar categorías"
      : "Load categories";
  const more = assignee
    ? es
      ? "Más colaboradores"
      : "More collaborators"
    : es
      ? "Más categorías"
      : "More categories";
  const clear = assignee
    ? es
      ? "Quitar filtro de responsable"
      : "Clear assignee filter"
    : es
      ? "Quitar filtro de categoría"
      : "Clear category filter";
  const me = es ? "Yo" : "Me";
  const base = assignee ? "/api/v1/assistant-links/" : "/api/v1/categories/";
  const option = assignee ? assistantId : "Salud · #ff0000";
  const list = Promise.withResolvers<Response>();
  for (const [action] of traces[key]) {
    switch (action) {
      case "load":
        if (assignee && !identity)
          get.mockResolvedValueOnce(
            Response.json({ ownerId: owner.toUpperCase() }),
          );
        get.mockReturnValueOnce(list.promise);
        await act(async () => {
          const control = ui.button(load)!;
          control.onPress!();
          control.onPress!();
        });
        expect(get.mock.calls).toEqual([
          ...(assignee ? [["/api/v1/appointments/mine"]] : []),
          ...(!identity ? [[base]] : []),
        ]);
        expect(ui.button(load)?.disabled).toBe(true);
        break;
      case "bad":
      case "expired":
        await act(async () => list.resolve(failure!));
        if (action === "expired") expect(onUnauthorized).toHaveBeenCalledOnce();
        else {
          expect(ui.notice()).toEqual([
            assignee
              ? es
                ? "No se pudieron cargar los responsables."
                : "Could not load assignees."
              : es
                ? "No se pudo cargar el catálogo."
                : "Could not load categories.",
          ]);
          expect(ui.button(me)).toBeUndefined();
        }
        expect(ui.button(option)).toBeUndefined();
        expect(ui.button(load)?.disabled).toBe(false);
        break;
      case "none":
        await act(async () =>
          list.resolve(
            Response.json({
              items: assignee ? [ignored] : [],
              nextCursor: null,
            }),
          ),
        );
        expect(ui.contents()).toContain(
          assignee
            ? es
              ? "No hay colaboradores activos."
              : "No active collaborators."
            : es
              ? "No hay categorías activas."
              : "No active categories.",
        );
        expect(ui.button(cursor)).toBeUndefined();
        break;
      case "first":
        await act(async () =>
          list.resolve(
            Response.json({
              items: assignee ? [ignored, link] : [category],
              nextCursor: cursor,
            }),
          ),
        );
        expect(ui.button(option)).toBeDefined();
        expect(ui.button(cursor)).toBeUndefined();
        expect(ui.button(more)).toBeDefined();
        break;
      case "nextPage":
        get.mockResolvedValueOnce(
          Response.json({
            items: [
              assignee
                ? { ...link, id: cursor, assistantId: id }
                : { ...category, id: cursor, name: "Viaje" },
            ],
            nextCursor: null,
          }),
        );
        await ui.press(more);
        expect(get).toHaveBeenLastCalledWith(base + "page/" + cursor);
        expect(ui.button(more)).toBeUndefined();
        expect(ui.button(assignee ? id : "Viaje · #ff0000")).toBeDefined();
        expect(ui.button(option)).toBeDefined();
        break;
      case "choose":
        if (assignee) {
          await ui.press(me);
          expect(notify).toHaveBeenCalledExactlyOnceWith(owner);
        }
        await ui.press(option);
        expect(notify).toHaveBeenLastCalledWith(assignee ? assistantId : id);
        expect(ui.button("✓ " + option)?.accessibilityState?.selected).toBe(
          true,
        );
        expect(ui.button(clear)).toBeDefined();
        break;
      case "clear":
        await ui.press(clear);
        expect(notify).toHaveBeenLastCalledWith("");
        expect(ui.button(clear)).toBeUndefined();
        break;
      default:
        throw Error(action);
    }
  }
  if (key !== "Cleared") expect(notify).not.toHaveBeenCalled();
}
for (const assignee of [true, false]) {
  const subject = assignee ? "assignee " : "category ";
  for (const es of [true, false]) {
    const lang = subject + (es ? "es " : "en ");
    for (const key of ["Cleared", "Empty"] as const)
      it(lang + key, () => replay(key, assignee, es));
    it(lang + "expired", () => replay("Expired", assignee, es, status(401)));
    it(lang + "unavailable", () => replay("Error", assignee, es, status(503)));
  }
  for (const [i, invalid] of [
    { items: null },
    { nextCursor: 1 },
    { nextCursor: "bad" },
    { items: [null] },
    ...[
      { id: 4 },
      { id: "bad" },
      ...(assignee
        ? [{ assistantId: 1 }, { assistantId: "bad" }, { role: "other" }]
        : [{ name: null }, { color: 2 }]),
    ].map((v) => ({ items: [{ ...(assignee ? link : category), ...v }] })),
  ].entries())
    it(subject + "invalid " + i, () =>
      replay(
        "Error",
        assignee,
        false,
        Response.json({ items: [], nextCursor: null, ...invalid }),
      ),
    );
}
it("expired identity", () => replay("Expired", true, false, status(401), true));
for (const [i, failure] of [
  status(503),
  Response.json(null),
  Response.json({ ownerId: 1 }),
  Response.json({ ownerId: "bad" }),
].entries())
  it("invalid identity " + i, () =>
    replay("Error", true, false, failure, true),
  );
