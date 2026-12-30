import { act, mount, text } from "./coverage-mobile-controls";

import { it, expect, vi } from "vitest";

import { CustomModalities } from "../src/CustomModalities";
import { CustomModalityHistory } from "../src/CustomModalityHistory";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/modalities.json";

const get = vi.fn(),
  write = vi.fn();
const id = "11111111-1111-4111-8111-111111111111";
const row = { id, name: "Consulta", version: 2 };
const status = (code: number) => new Response(null, { status: code });
async function replay(
  key: keyof typeof traces,
  es: boolean,
  mode: "create" | "edit" | "retire",
  failure?: Response,
) {
  const onUnauthorized = vi.fn();
  const ui = await mount(() =>
    CustomModalities({
      session: { read: get, write } as Parameters<
        typeof CustomModalities
      >[0]["session"],
      locale: es ? "es-MX" : "en-US",
      onUnauthorized,
    }),
  );
  const owner = es ? "Propietario" : "Owner",
    name = es ? "Nombre" : "Name",
    load = es ? "Cargar catálogo" : "Load catalog",
    more = es ? "Cargar más" : "Load more";
  const button =
    mode === "edit"
      ? es
        ? "Confirmar edición"
        : "Confirm edit"
      : mode === "retire"
        ? es
          ? "Confirmar retiro"
          : "Confirm retirement"
        : es
          ? "Crear"
          : "Create";
  const base = "/api/v1/custom-modalities/" + (es ? "me" : "owner%2F2");
  const list = Promise.withResolvers<Response>(),
    submission = Promise.withResolvers<Response>();
  for (const [action] of traces[key]) {
    switch (action) {
      case "load":
        if (!es) await ui.change(owner, " owner/2 ");
        expect(!!ui.child(CustomModalityHistory)).toBe(es);
        get.mockReturnValueOnce(list.promise);
        await ui.press(load);
        expect(get).toHaveBeenCalledExactlyOnceWith(base);
        expect(ui.button(load)?.disabled).toBe(true);
        break;
      case "fail":
        await act(async () => list.resolve(failure!));
        expect(ui.notice()[0]).toContain(
          es ? "No se pudo cargar" : "Could not load",
        );
        break;
      case "deny":
        await act(async () => list.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "first":
        await act(async () =>
          list.resolve(Response.json({ items: [row], nextCursor: "a/b" })),
        );
        expect(ui.contents()).toContain(row.name);
        break;
      case "more":
        get.mockResolvedValueOnce(
          Response.json({
            items: [{ ...row, id: "second", name: "Clase" }],
            nextCursor: null,
          }),
        );
        await ui.press(more);
        expect(get).toHaveBeenLastCalledWith(base + "/page/a%2Fb");
        expect(
          ui
            .buttons()
            .filter((b) => text(b.children) === (es ? "Editar" : "Edit")),
        ).toHaveLength(2);
        break;
      case "switchOwner":
        await ui.change(owner, es ? "other" : "");
        expect(
          ui
            .buttons()
            .filter((b) => text(b.children) === (es ? "Editar" : "Edit")),
        ).toHaveLength(0);
        expect(!!ui.child(CustomModalityHistory)).toBe(!es);
        break;
      case "choose":
        if (mode === "edit") {
          await ui.press(es ? "Editar" : "Edit");
          expect(ui.field(name).value).toBe(row.name);
        }
        if (mode === "retire") {
          await ui.press(es ? "Retirar" : "Retire");
          expect(ui.contents()).toContain(
            (es ? "Confirmar retiro de" : "Confirm retirement of") +
              ": Consulta",
          );
        } else await ui.change(name, key === "Invalid" ? " " : "Taller");
        expect(write).not.toHaveBeenCalled();
        break;
      case "back":
        await ui.press(
          mode === "edit"
            ? es
              ? "Cancelar edición"
              : "Cancel edit"
            : es
              ? "Volver"
              : "Back",
        );
        expect(ui.button(button)).toBeUndefined();
        expect(ui.field(name).value).toBe("");
        expect(write).not.toHaveBeenCalled();
        break;
      case "invalid":
        await ui.press(button);
        expect(write).not.toHaveBeenCalled();
        expect(
          ui
            .buttons()
            .filter((b) => text(b.children) === (es ? "Editar" : "Edit")),
        ).toHaveLength(2);
        break;
      case "confirm":
        write.mockReturnValueOnce(submission.promise);
        await ui.press(button);
        expect(write).toHaveBeenCalledExactlyOnceWith(
          base + "/" + (mode === "create" ? "create" : id + "/" + mode),
          {
            requestKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
            ...(mode === "create" ? {} : { confirmed: true, baseVersion: 2 }),
            ...(mode === "retire" ? {} : { name: "Taller" }),
          },
        );
        expect(ui.button(load)?.disabled).toBe(true);
        break;
      case "denied":
        await act(async () => submission.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "conflict":
        await act(async () => submission.resolve(failure!));
        expect(ui.notice()[0]).toContain(es ? "No se aplicó" : "Not applied");
        expect(ui.button(load)?.disabled).toBe(false);
        break;
      case "uncertain":
        await act(async () => submission.resolve(failure!));
        expect(ui.notice()[0]).toContain(
          es ? "Resultado no confirmado" : "Result unconfirmed",
        );
        expect(ui.button(load)?.disabled).toBe(true);
        break;
      case "retry":
      case "saved": {
        const receipt = Response.json({
          id: mode === "create" ? "new" : id,
          version: mode === "create" ? 1 : 3,
        });
        if (action === "retry") {
          write.mockResolvedValueOnce(receipt);
          await ui.press(
            es ? "Reintentar la misma solicitud" : "Retry the same request",
          );
          expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
        } else await act(async () => submission.resolve(receipt));
        expect(ui.notice()[0]).toContain(
          es ? "Cambio confirmado" : "Change confirmed",
        );
        expect(ui.field(name).value).toBe("");
        expect(
          ui
            .buttons()
            .filter((b) => text(b.children) === (es ? "Editar" : "Edit")),
        ).toHaveLength(0);
        break;
      }
      default:
        throw Error(action);
    }
  }
}
for (const es of [true, false]) {
  const lang = es ? "es " : "en ";
  for (const key of ["Expired", "Cleared"] as const)
    it(lang + key, () => replay(key, es, "create"));
  it(lang + "unavailable", () => replay("Error", es, "create", status(500)));
  for (const mode of ["create", "edit", "retire"] as const) {
    const name = lang + mode + " ";
    if (mode !== "retire")
      it(name + "blank", () => replay("Invalid", es, mode));
    if (mode !== "create") it(name + "back", () => replay("Back", es, mode));
    for (const key of ["Saved", "Denied"] as const)
      it(name + key, () => replay(key, es, mode));
    for (const code of [400, 404, 409, 412])
      it(name + code, () => replay("Conflict", es, mode, status(code)));
    for (const [i, failure] of [
      status(503),
      Response.json({ id: 1, version: 2 }),
      Response.json({ id, version: 1.5 }),
    ].entries())
      it(name + "retry " + i, () => replay("Resolved", es, mode, failure));
  }
}
for (const [i, invalid] of [
  { items: null },
  { nextCursor: 3 },
  ...[{ id: 1 }, { name: null }, { version: 1.5 }].map((p) => ({
    items: [{ ...row, ...p }],
  })),
].entries())
  it("invalid catalog " + i, () =>
    replay(
      "Error",
      false,
      "create",
      Response.json({ items: [], nextCursor: null, ...invalid }),
    ),
  );
