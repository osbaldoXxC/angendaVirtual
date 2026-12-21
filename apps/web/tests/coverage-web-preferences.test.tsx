import { act } from "react";
import { it, expect, vi } from "vitest";
import { mount } from "./coverage-web-controls";
import { ReminderPreferences } from "../src/ReminderPreferences";
import { getWithSession, post } from "../src/http";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/preferences.json";
vi.mock("../src/http", () => ({ getWithSession: vi.fn(), post: vi.fn() }));
const get = vi.mocked(getWithSession),
  write = vi.mocked(post);
const status = (code: number) => new Response(null, { status: code });
const endpoint = "/api/v1/reminder-preferences/";
const current = () => Response.json({ offsetsMs: [120000] });
async function replay(
  key: keyof typeof traces,
  es: boolean,
  failure?: Response | Error,
  value = "60000, 31536000000",
  message = "",
) {
  const onUnauthorized = vi.fn();
  const ui = await mount(() =>
    ReminderPreferences({ locale: es ? "es-MX" : "en-US", onUnauthorized }),
  );
  const load = es ? "Cargar preferencias" : "Load preferences",
    save = es ? "Guardar preferencias" : "Save preferences",
    input = es ? "Intervalos en milisegundos" : "Offsets in milliseconds";
  const list = Promise.withResolvers<Response>(),
    submission = Promise.withResolvers<Response>();
  for (const [action] of traces[key]) {
    switch (action) {
      case "load":
        get.mockReturnValueOnce(list.promise);
        await ui.press(load);
        expect(get).toHaveBeenCalledExactlyOnceWith(endpoint);
        expect(ui.button(save)).toBeUndefined();
        break;
      case "failed":
        await act(async () => list.resolve(failure as Response));
        expect(ui.notice()[0]).toContain(
          es ? "No se pudieron cargar" : "Could not load",
        );
        expect(ui.button(save)).toBeUndefined();
        break;
      case "expired":
        await act(async () => list.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "accept":
        await act(async () => list.resolve(current()));
        expect(ui.field(input).value).toBe("120000");
        break;
      case "edit":
        await ui.change(input, value);
        expect(ui.field(input).value).toBe(value);
        expect(write).not.toHaveBeenCalled();
        break;
      case "reject":
        await ui.press(save);
        expect(ui.notice()[0]).toContain(es ? "Usa hasta 20" : "Use up to 20");
        expect(write).not.toHaveBeenCalled();
        break;
      case "save":
        write.mockReturnValueOnce(submission.promise);
        await ui.press(save);
        expect(write).toHaveBeenCalledExactlyOnceWith(endpoint + "update", {
          offsetsMs: value ? [60000, 31536000000] : [],
        });
        expect(ui.field(input).disabled).toBe(true);
        expect(ui.button(load)?.disabled).toBe(true);
        break;
      case "denied":
        await act(async () => submission.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "conflict":
        await act(async () => submission.resolve(failure as Response));
        expect(ui.notice()[0]).toContain(message);
        expect(ui.field(input).value).toBe(value);
        expect(ui.button(save)?.disabled).toBe(false);
        break;
      case "success":
        await act(async () =>
          submission.resolve(
            Response.json({ offsetsMs: value ? [60000, 31536000000] : [] }),
          ),
        );
        expect(ui.notice()).toEqual([
          es ? "Preferencias guardadas." : "Preferences saved.",
        ]);
        expect(ui.field(input).value).toBe(value);
        break;
      case "uncertain":
        await act(async () =>
          failure instanceof Error
            ? submission.reject(failure)
            : submission.resolve(failure!),
        );
        expect(ui.notice()[0]).toContain(es ? "Vuelve a cargar" : "Reload");
        expect(ui.button(save)).toBeUndefined();
        break;
      case "reload":
        get.mockResolvedValueOnce(current());
        await ui.press(load);
        expect(ui.field(input).value).toBe("120000");
        expect(write).toHaveBeenCalledTimes(1);
        expect(ui.notice()).toEqual([]);
        break;
      default:
        throw Error(action);
    }
  }
}
const tooMany = Array.from({ length: 21 }, (_, i) => 60000 + i);
for (const es of [true, false]) {
  const lang = es ? "es " : "en ";
  for (const key of ["Expired", "Denied", "Saved"] as const)
    it(lang + key, () => replay(key, es));
  it(lang + "clear", () => replay("Saved", es, undefined, ""));
  it(lang + "load failure", () => replay("Error", es, status(500)));
  it(lang + "pending", () =>
    replay(
      "Conflict",
      es,
      Response.json({ code: "PENDING_REMINDERS" }, { status: 409 }),
      undefined,
      es ? "Hay recordatorios" : "Pending reminders",
    ),
  );
  it(lang + "limit", () =>
    replay(
      "Conflict",
      es,
      status(409),
      undefined,
      es ? "Se supera" : "The reminder limit",
    ),
  );
  it(lang + "bad input", () =>
    replay("Conflict", es, status(400), undefined, es ? "Revisa" : "Check"),
  );
  for (const [i, failure] of [
    status(503),
    new Error("timeout"),
    Response.json({ offsetsMs: [1] }),
  ].entries())
    it(lang + "recover " + i, () => replay("Recovered", es, failure));
  for (const value of [
    "60000,60000",
    "60000.1",
    "31536000001",
    "59999",
    "9007199254740992",
    tooMany.join(","),
  ])
    it(lang + "reject " + value, () => replay("Invalid", es, undefined, value));
}
for (const [i, offsetsMs] of [
  null,
  [1],
  [60000.5],
  [31536000001],
  [60000, 60000],
  tooMany,
].entries())
  it("invalid stored values " + i, () =>
    replay("Error", false, Response.json({ offsetsMs })),
  );
