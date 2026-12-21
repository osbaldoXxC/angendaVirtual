import { act } from "react";
import { it, expect, vi } from "vitest";
import { mount } from "./coverage-web-controls";
import { CategoryManagement } from "../src/CategoryManagement";
import { post } from "../src/http";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/manage.json";
vi.mock("../src/http", () => ({ post: vi.fn() }));
const write = vi.mocked(post);
const item = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Salud",
  color: "#11ff00",
  version: 2,
};
const status = (code: number) => new Response(null, { status: code });
async function replay(
  key: keyof typeof traces,
  es: boolean,
  mode: "edit" | "retire",
  failure?: Response,
  omit = "",
) {
  const onUnauthorized = vi.fn(),
    onChanged = vi.fn(),
    onClose = vi.fn();
  const ui = await mount(() =>
    CategoryManagement({
      locale: es ? "es-MX" : "en-US",
      mode,
      item,
      onUnauthorized,
      onChanged,
      onClose,
    }),
  );
  const review = es ? "Revisar cambio" : "Review change",
    confirm = es ? "Confirmar" : "Confirm",
    close = es ? "Cerrar" : "Close",
    retry = es ? "Reintentar la misma solicitud" : "Retry the same request";
  const submission = Promise.withResolvers<Response>();
  for (const [action] of traces[key]) {
    switch (action) {
      case "draft":
        expect(ui.contents()).toContain("Salud");
        if (mode === "edit") {
          await ui.change(
            es ? "Nombre" : "Name",
            omit === "name" ? " " : "Control",
          );
          await ui.change("Color", omit === "color" ? " " : "#334455");
        } else expect(ui.tags("input")).toHaveLength(0);
        break;
      case "review":
        await ui.press(review);
        expect(write).not.toHaveBeenCalled();
        expect(ui.button(confirm)).toBeDefined();
        if (mode === "retire")
          expect(ui.contents()).toContain(
            es ? "dejará de aparecer" : "no longer appear",
          );
        else if (!omit) expect(ui.contents()).toContain("Control · #334455");
        break;
      case "back":
        await ui.press(es ? "Volver" : "Back");
        expect(ui.button(review)).toBeDefined();
        await ui.press(close);
        expect(onClose).toHaveBeenCalledOnce();
        expect(write).not.toHaveBeenCalled();
        break;
      case "invalid":
        if (omit === "key") vi.stubGlobal("crypto", undefined);
        await ui.press(confirm);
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
      case "confirm":
        write.mockReturnValueOnce(submission.promise);
        await ui.press(confirm);
        expect(write).toHaveBeenCalledExactlyOnceWith(
          "/api/v1/categories/" + item.id + "/" + mode,
          {
            requestKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
            baseVersion: 2,
            confirmed: true,
            ...(mode === "edit" ? { name: "Control", color: "#334455" } : {}),
          },
        );
        expect(ui.button(close)?.disabled).toBe(true);
        break;
      case "expired":
        await act(async () => submission.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "conflict":
        await act(async () => submission.resolve(failure!));
        expect(ui.notice()[0]).toContain(es ? "No se aplicó" : "not applied");
        expect(ui.button(review)).toBeUndefined();
        expect(ui.button(close)?.disabled).toBe(false);
        break;
      case "uncertain":
        await act(async () => submission.resolve(failure!));
        expect(ui.button(close)?.disabled).toBe(true);
        expect(ui.button(retry)?.disabled).toBe(false);
        expect(onChanged).not.toHaveBeenCalled();
        break;
      case "retry":
      case "saved": {
        const receipt = Response.json({ version: 3 });
        if (action === "retry") {
          write.mockResolvedValueOnce(receipt);
          await ui.press(retry);
          expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
        } else await act(async () => submission.resolve(receipt));
        expect(onChanged).toHaveBeenCalledOnce();
        expect(ui.notice()[0]).toContain(
          es ? "Cambio confirmado" : "Change confirmed",
        );
        expect(ui.button(confirm)).toBeUndefined();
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
  for (const mode of ["edit", "retire"] as const) {
    const label = mode + (es ? " es " : " en ");
    for (const key of ["Back", "Expired", "Saved"] as const)
      it(label + key, () => replay(key, es, mode));
    for (const code of [400, 404, 409, 412])
      it(label + code, () => replay("Conflict", es, mode, status(code)));
    for (const [i, failure] of [
      status(503),
      Response.json({ version: 2 }),
      Response.json({ version: 0.5 }),
    ].entries())
      it(label + "retry " + i, () => replay("Resolved", es, mode, failure));
  }
  for (const omit of ["name", "color", "key"])
    it((es ? "es " : "en ") + omit, () =>
      replay("Invalid", es, "edit", undefined, omit),
    );
}
