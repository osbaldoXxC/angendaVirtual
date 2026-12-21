import { act, mount, text } from "./coverage-mobile-controls";

import { it, expect, vi } from "vitest";

import { MyReminders } from "../src/MyReminders";
import { ReceivedReminders } from "../src/ReceivedReminders";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/reminders.json";

const get = vi.fn(),
  write = vi.fn();
const item = {
  id: "first",
  appointmentId: "visit-A",
  dueAt: "2026-01-03T10:00:00Z",
  revision: 1,
};
const page = { items: [item], nextCursor: "page/2" };
const status = (code: number) => new Response(null, { status: code });
async function replay(
  key: keyof typeof traces,
  es: boolean,
  received: boolean,
  issue?: Response | Error,
) {
  const onUnauthorized = vi.fn();
  const component = received ? ReceivedReminders : MyReminders;
  const ui = await mount(() =>
    component({
      session: { read: get, write } as Parameters<
        typeof component
      >[0]["session"],
      locale: es ? "es-MX" : "en-US",
      onUnauthorized,
    }),
  );
  const owner = es ? "Identificador del propietario" : "Owner identifier";
  const load = received
    ? es
      ? "Consultar"
      : "Load"
    : es
      ? "Actualizar"
      : "Refresh";
  const more = es ? "Cargar más" : "Load more";
  const cancel = es ? "Cancelar recordatorio" : "Cancel reminder";
  const confirm = es ? "Confirmar cancelación" : "Confirm cancellation";
  const back = es ? "Volver" : "Back";
  const retry = es ? "Reintentar" : "Retry";
  const base =
    "/api/v1/reminders/" + (received ? "received/owner/person%2FA" : "mine");
  const list = Promise.withResolvers<Response>();
  const send = Promise.withResolvers<Response>();
  async function doubleClick(label: string) {
    const b = ui.button(label)!;
    expect(b.disabled).toBe(false);
    await act(async () => {
      b.onPress!();
      b.onPress!();
    });
  }
  for (const [action] of traces[key]) {
    switch (action) {
      case "lookup":
        if (received) {
          await ui.change(owner, "   ");
          expect(ui.button(load)?.disabled).toBe(true);
          await ui.change(owner, " person/A ");
        }
        get.mockReturnValueOnce(list.promise);
        await doubleClick(load);
        expect(get).toHaveBeenCalledExactlyOnceWith(base);
        expect(ui.button(load)?.disabled).toBe(true);
        if (received)
          expect(ui.field(owner)).toMatchObject({ editable: false });
        break;
      case "invalid":
        await act(async () => list.resolve(issue as Response));
        expect(ui.notice()[0]).toContain(
          es
            ? "No se pudieron cargar los recordatorios"
            : "Could not load reminders",
        );
        expect(
          ui
            .tags("Text")
            .filter((p) =>
              text(p.children).includes(es ? " · Cita:" : " · Appointment:"),
            ),
        ).toHaveLength(0);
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
        await act(async () => list.resolve(Response.json(page)));
        expect(ui.contents()).toContain("visit-A");
        expect(ui.button(more)?.disabled).toBe(false);
        break;
      case "ownerChange":
        await ui.change(owner, "person/B");
        expect(ui.contents()).not.toContain("visit-A");
        expect(ui.button(more)).toBeUndefined();
        expect(get).toHaveBeenCalledTimes(1);
        break;
      case "more":
        get.mockResolvedValueOnce(
          Response.json({
            items: [{ ...item, id: "second", appointmentId: "visit-B" }],
            nextCursor: null,
          }),
        );
        await ui.press(more);
        expect(get).toHaveBeenLastCalledWith(base + "/page/page%2F2");
        expect(
          ui
            .tags("Text")
            .filter((p) =>
              text(p.children).includes(es ? " · Cita:" : " · Appointment:"),
            ),
        ).toHaveLength(2);
        expect(ui.button(more)).toBeUndefined();
        expect(ui.contents()).toContain("visit-B");
        break;
      case "ask":
        await ui.press(cancel);
        expect(ui.button(load)?.disabled).toBe(true);
        expect(ui.button(confirm)).toBeDefined();
        expect(write).not.toHaveBeenCalled();
        break;
      case "back":
        await ui.press(back);
        expect(ui.button(confirm)).toBeUndefined();
        expect(ui.button(cancel)?.disabled).toBe(false);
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
        expect(
          ui
            .tags("Text")
            .filter((p) =>
              text(p.children).includes(es ? " · Cita:" : " · Appointment:"),
            ),
        ).toHaveLength(2);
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
        expect(
          ui
            .tags("Text")
            .filter((p) =>
              text(p.children).includes(es ? " · Cita:" : " · Appointment:"),
            ),
        ).toHaveLength(1);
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
