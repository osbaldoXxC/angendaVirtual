import { act } from "react";
import { it, expect, vi } from "vitest";
import { mount } from "./coverage-web-controls";
import { HistoricalCorrection } from "../src/HistoricalCorrection";
import { getWithSession, post } from "../src/http";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/correction.json";
vi.mock("../src/http", () => ({ getWithSession: vi.fn(), post: vi.fn() }));
const get = vi.mocked(getWithSession),
  send = vi.mocked(post);
const appointment = {
  id: "11111111-1111-4111-8111-111111111111",
  version: 1,
  title: "Anterior",
  reason: "Revisión",
  place: "Clínica",
};
const fresh = {
  version: 4,
  historicalRevision: 2,
  title: "Vigente",
  reason: "Control",
  place: "Consultorio",
};
const status = (code: number) => new Response(null, { status: code });
async function replay(
  key: keyof typeof traces,
  es: boolean,
  civil: boolean,
  failure?: Response | Error,
  omit = "",
) {
  const onUnauthorized = vi.fn(),
    onChanged = vi.fn();
  const ui = await mount(() =>
    HistoricalCorrection({
      locale: es ? "es-MX" : "en-US",
      appointment,
      civil,
      onUnauthorized,
      onChanged,
    }),
  );
  const open = es ? "Preparar corrección" : "Prepare correction",
    confirm = es ? "Confirmar corrección" : "Confirm correction",
    retry = es ? "Reintentar la misma solicitud" : "Retry the same request";
  const base =
    "/api/v1/appointments/" +
    (civil ? "civil/" : "") +
    appointment.id +
    "/historical-corrections";
  const list = Promise.withResolvers<Response>(),
    submission = Promise.withResolvers<Response>();
  const title = es ? "Título" : "Title";
  for (const [action] of traces[key]) {
    switch (action) {
      case "prepare":
        get.mockReturnValueOnce(list.promise);
        await ui.press(open);
        expect(get).toHaveBeenCalledExactlyOnceWith(base);
        expect(ui.button(open)?.disabled).toBe(true);
        break;
      case "fail":
        await act(async () => list.resolve(failure as Response));
        expect(ui.notice()[0]).toContain(
          es ? "No se pudo preparar" : "Could not prepare",
        );
        expect(ui.button(confirm)).toBeUndefined();
        break;
      case "expired":
        await act(async () => list.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "loaded":
        await act(async () => list.resolve(Response.json(fresh)));
        expect(ui.field(title).value).toBe(fresh.title);
        break;
      case "edit":
        await ui.change(title, omit === "title" ? " " : "Corregida");
        await ui.change(
          es ? "Motivo" : "Reason",
          omit === "reason" ? " " : "Seguimiento",
        );
        await ui.change(
          es ? "Lugar" : "Place",
          omit === "place" ? " " : "Sala 2",
        );
        await act(async () =>
          ui.tags("textarea")[0].onChange!({
            target: {
              value: omit === "justification" ? " " : "Dato incorrecto",
              checked: false,
            },
          }),
        );
        expect(send).not.toHaveBeenCalled();
        break;
      case "invalid":
        await ui.press(confirm);
        expect(ui.notice()[0]).toContain(
          es ? "Completa los campos" : "Complete the fields",
        );
        expect(send).not.toHaveBeenCalled();
        break;
      case "submit":
        send.mockReturnValueOnce(submission.promise);
        await ui.press(confirm);
        expect(send).toHaveBeenCalledExactlyOnceWith(base, {
          baseVersion: 4,
          baseHistoricalRevision: 2,
          requestKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
          confirmed: true,
          title: "Corregida",
          reason: "Seguimiento",
          place: omit === "place" ? " " : "Sala 2",
          justification: "Dato incorrecto",
        });
        expect(ui.tags("fieldset")[0].disabled).toBe(true);
        break;
      case "deny":
        await act(async () => submission.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "stale":
        await act(async () => submission.resolve(failure as Response));
        expect(ui.notice()[0]).toContain(
          es ? "La cita cambió" : "The appointment changed",
        );
        expect(ui.button(open)).toBeDefined();
        expect(ui.button(retry)).toBeUndefined();
        break;
      case "uncertain":
        await act(async () =>
          failure instanceof Error
            ? submission.reject(failure)
            : submission.resolve(failure!),
        );
        expect(ui.notice()[0]).toContain(
          es ? "Resultado no confirmado" : "Result not confirmed",
        );
        expect(ui.button(retry)?.disabled).toBe(false);
        expect(onChanged).not.toHaveBeenCalled();
        break;
      case "retry":
      case "saved":
        if (action === "retry") {
          send.mockResolvedValueOnce(status(204));
          await ui.press(retry);
          expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
        } else await act(async () => submission.resolve(status(204)));
        expect(onChanged).toHaveBeenCalledOnce();
        expect(ui.notice()).toEqual([
          es ? "Corrección guardada." : "Correction saved.",
        ]);
        expect(ui.button(open)).toBeDefined();
        break;
      default:
        throw Error(action);
    }
  }
  if (!["Resolved", "Saved"].includes(key))
    expect(onChanged).not.toHaveBeenCalled();
}
for (const es of [true, false]) {
  const lang = es ? "es " : "en ";
  for (const key of ["Expired", "Denied", "Saved"] as const)
    it(lang + key, () => replay(key, es, es));
  it(lang + "optional place", () =>
    replay("Saved", es, es, undefined, "place"),
  );
  for (const field of ["title", "reason", "justification"])
    it(lang + "missing " + field, () =>
      replay("Invalid", es, es, undefined, field),
    );
  for (const code of [400, 404, 409, 412])
    it(lang + "conflict " + code, () => replay("Stale", es, es, status(code)));
  it(lang + "server error", () => replay("Error", es, es, status(503)));
  it(lang + "timeout", () => replay("Resolved", es, es, new Error("timeout")));
  it(lang + "retry", () => replay("Resolved", es, es, status(503)));
}
for (const [i, invalid] of [
  { version: 1.5 },
  { historicalRevision: -1 },
  { historicalRevision: 0.5 },
  { title: null },
  { reason: 1 },
  { place: 4 },
].entries())
  it("invalid correction " + i, () =>
    replay("Error", false, false, Response.json({ ...fresh, ...invalid })),
  );
