import { act, mount, text } from "./coverage-mobile-controls";

import { it, expect, vi } from "vitest";

import { Categories } from "../src/Categories";
import { CategoryManagement } from "../src/CategoryManagement";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/categories.json";

const get = vi.fn(),
  write = vi.fn();
const id = "11111111-1111-4111-8111-111111111111";
const category = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Salud",
  color: "#ff0000",
  version: 2,
};
const other = {
  ...category,
  id: "33333333-3333-4333-8333-333333333333",
  name: "Trabajo",
};
const page = { items: [category], nextCursor: "page/2" };
const status = (code: number) => new Response(null, { status: code });
const base = "/api/v1/categories/",
  target = base + "appointments/" + id;
const ten = Array.from({ length: 10 }, (_, i) => ({
  ...category,
  name: "Cat " + i,
  id: "c" + i,
}));
async function replay(
  key: keyof typeof traces,
  es: boolean,
  failure?: Response,
  omit = "",
) {
  const onUnauthorized = vi.fn(),
    onChanged = vi.fn();
  const ui = await mount(() =>
    Categories({
      session: { read: get, write } as Parameters<
        typeof Categories
      >[0]["session"],
      locale: es ? "es-MX" : "en-US",
      onUnauthorized,
      onChanged,
    }),
  );
  const load = es ? "Cargar categorías" : "Load categories",
    more = es ? "Cargar más" : "Load more";
  const create = es ? "Crear categoría" : "Create category",
    name = es ? "Nombre" : "Name",
    identifier = es ? "Identificador de cita" : "Appointment identifier",
    lookup = es
      ? "Consultar categorías de la cita"
      : "Load appointment categories";
  const review = es ? "Revisar asignación" : "Review assignment",
    confirm = es ? "Confirmar" : "Confirm",
    retry = es ? "Reintentar la misma solicitud" : "Retry the same request";
  const list = Promise.withResolvers<Response>(),
    selected = Promise.withResolvers<Response>(),
    submission = Promise.withResolvers<Response>();
  for (const [action] of traces[key]) {
    switch (action) {
      case "load":
        get.mockReturnValueOnce(list.promise);
        await ui.press(load);
        expect(get).toHaveBeenCalledExactlyOnceWith(base);
        expect(ui.button(create)?.disabled).toBe(true);
        break;
      case "bad":
      case "badTarget":
        await act(async () =>
          (action === "bad" ? list : selected).resolve(failure!),
        );
        expect(ui.notice()[0]).toContain(
          es ? "No se pudieron" : "Could not load",
        );
        expect(ui.button(review)).toBeUndefined();
        break;
      case "deny":
        await act(async () => list.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "catalog":
        await act(async () => list.resolve(Response.json(page)));
        expect(
          ui
            .buttons()
            .filter((b) => text(b.children) === (es ? "Editar" : "Edit")),
        ).toHaveLength(1);
        break;
      case "more":
        get.mockResolvedValueOnce(
          Response.json({ items: [other], nextCursor: null }),
        );
        await ui.press(more);
        expect(get).toHaveBeenLastCalledWith(base + "page/page%2F2");
        expect(
          ui
            .buttons()
            .filter((b) => text(b.children) === (es ? "Editar" : "Edit")),
        ).toHaveLength(2);
        break;
      case "manage":
        await ui.press(es ? "Retirar" : "Edit");
        expect(ui.child(CategoryManagement)).toMatchObject({
          item: category,
          mode: es ? "retire" : "edit",
        });
        expect(ui.button(create)?.disabled).toBe(true);
        break;
      case "updated":
        await act(async () => ui.child(CategoryManagement)!.onChanged());
        expect(
          ui
            .buttons()
            .filter((b) => text(b.children) === (es ? "Editar" : "Edit")),
        ).toHaveLength(0);
        await act(async () => ui.child(CategoryManagement)!.onClose());
        expect(ui.button(create)?.disabled).toBe(false);
        break;
      case "invalidId":
        await ui.change(identifier, "bad");
        await ui.press(lookup);
        expect(get).toHaveBeenCalledTimes(2);
        expect(ui.notice()[0]).toContain(
          es ? "Revisa el identificador" : "Check the appointment",
        );
        break;
      case "lookup":
        await ui.change(identifier, id);
        get.mockReturnValueOnce(selected.promise);
        await ui.press(lookup);
        expect(get).toHaveBeenLastCalledWith(target);
        break;
      case "historical":
        await act(async () =>
          selected.resolve(
            Response.json({
              version: 4,
              items: [{ ...category, retired: true }],
            }),
          ),
        );
        expect(
          ui.buttons().find((b) => text(b.children).startsWith("✓ Salud ("))
            ?.disabled,
        ).toBe(true);
        expect(ui.button("Trabajo · " + other.color)?.disabled).toBe(true);
        expect(ui.button(review)?.disabled).toBe(true);
        expect(write).not.toHaveBeenCalled();
        break;
      case "full":
        await act(async () =>
          selected.resolve(Response.json({ version: 4, items: ten })),
        );
        await ui.press("Salud · " + category.color);
        expect(!!ui.button("✓ Salud")).toBe(false);
        expect(
          ui.buttons().filter((b) => text(b.children).startsWith("✓ ")),
        ).toHaveLength(10);
        break;
      case "selection":
        await act(async () =>
          selected.resolve(Response.json({ version: 4, items: [category] })),
        );
        expect(!!ui.button("✓ Salud")).toBe(true);
        await ui.press("✓ Salud");
        expect(!!ui.button("✓ Salud")).toBe(false);
        if (omit !== "all") {
          await ui.press("Trabajo · " + other.color);
          expect(!!ui.button("✓ Trabajo")).toBe(true);
        }
        break;
      case "review":
        await ui.press(review);
        expect(ui.contents()).toContain(
          omit === "all" ? (es ? "ninguna" : "none") : "Trabajo",
        );
        expect(ui.button(confirm)).toBeDefined();
        expect(write).not.toHaveBeenCalled();
        break;
      case "back":
        await ui.press(es ? "Volver" : "Back");
        expect(ui.button(confirm)).toBeUndefined();
        expect(write).not.toHaveBeenCalled();
        break;
      case "enter":
        await ui.change(name, omit === "name" ? " " : "Personal");
        await ui.change("Color", omit === "color" ? " " : "#aabbcc");
        break;
      case "invalid":
        if (omit === "key") vi.stubGlobal("crypto", undefined);
        await ui.press(create);
        expect(ui.notice()[0]).toContain(
          omit === "key"
            ? es
              ? "clave segura"
              : "secure request key"
            : es
              ? "nombre y color"
              : "name and color",
        );
        expect(write).not.toHaveBeenCalled();
        break;
      case "create":
      case "confirm": {
        const assign = action === "confirm";
        write.mockReturnValueOnce(submission.promise);
        await ui.press(assign ? confirm : create);
        expect(write).toHaveBeenCalledExactlyOnceWith(assign ? target : base, {
          requestKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
          ...(assign
            ? { baseVersion: 4, categoryIds: omit === "all" ? [] : [other.id] }
            : { name: "Personal", color: "#aabbcc" }),
        });
        expect(ui.button(create)?.disabled).toBe(true);
        break;
      }
      case "expired":
        await act(async () => submission.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "failedCreate":
      case "conflict":
        await act(async () => submission.resolve(failure!));
        expect(ui.notice()[0]).toContain(
          es ? "La solicitud no se aplicó" : "The request was not applied",
        );
        expect(ui.button(review)).toBeUndefined();
        expect(ui.button(retry)).toBeUndefined();
        break;
      case "uncertain":
      case "repeatCreate":
        await act(async () => submission.resolve(failure!));
        expect(ui.button(retry)?.disabled).toBe(false);
        expect(ui.notice()[0]).toContain(es ? "Reintenta" : "Retry");
        expect(onChanged).not.toHaveBeenCalled();
        break;
      case "created":
      case "saved":
      case "retry":
      case "retryNew": {
        const assign = action === "saved" || action === "retry";
        const receipt = assign
          ? Response.json({ version: 5 })
          : Response.json({ id, version: 1 }, { status: 201 });
        if (action === "retry" || action === "retryNew") {
          write.mockResolvedValueOnce(receipt);
          await ui.press(retry);
          expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
        } else await act(async () => submission.resolve(receipt));
        expect(ui.notice()).toEqual([
          es ? "Cambio confirmado." : "Change confirmed.",
        ]);
        expect(onChanged).toHaveBeenCalledTimes(assign ? 1 : 0);
        expect(ui.button(review)).toBeUndefined();
        if (!assign) {
          expect(ui.field(name).value).toBe("");
          expect(ui.field("Color").value).toBe("");
        }
        break;
      }
      default:
        throw Error(action);
    }
  }
}
for (const es of [true, false]) {
  const name = es ? "es " : "en ";
  for (const key of [
    "Expired",
    "Refreshed",
    "InvalidId",
    "Locked",
    "Full",
    "Back",
    "Created",
    "Saved",
    "Denied",
  ] as const)
    it(name + key, () => replay(key, es));
  it(name + "clear assignment", () => replay("Saved", es, undefined, "all"));
  for (const omit of ["name", "color", "key"])
    it(name + "missing " + omit, () => replay("Invalid", es, undefined, omit));
  for (const key of ["Conflict", "Rejected"] as const)
    for (const code of [400, 404, 409, 412])
      it(name + key + code, () => replay(key, es, status(code)));
  for (const [i, failure] of [
    status(503),
    Response.json({ version: 4 }),
    Response.json({ version: 0.5 }),
  ].entries())
    it(name + "assignment retry " + i, () => replay("Resolved", es, failure));
  for (const [i, failure] of [
    status(503),
    Response.json({ version: 2, id }),
    Response.json({ version: 1, id: 3 }),
  ].entries())
    it(name + "create retry " + i, () => replay("NewSaved", es, failure));
  it(name + "load error", () => replay("BadPage", es, status(500)));
}
for (const [i, invalid] of [
  { items: null },
  { nextCursor: 3 },
  ...[
    { id: 3 },
    { name: 3 },
    { color: 3 },
    { version: 0 },
    { version: 1.5 },
  ].map((v) => ({ items: [{ ...category, ...v }] })),
].entries())
  it("catalog error " + i, () =>
    replay("BadPage", false, Response.json({ ...page, ...invalid })),
  );
for (const [i, invalid] of [
  { version: 0 },
  { version: 0.5 },
  { items: [...ten, other] },
].entries())
  it("appointment error " + i, () =>
    replay(
      "BadTarget",
      false,
      Response.json({ items: [], version: 3, ...invalid }),
    ),
  );
