import { act, mount, text } from "./coverage-mobile-controls";

import { it, expect, vi } from "vitest";

import { ReminderPanel } from "../src/ReminderPanel";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/panel.json";

const get = vi.fn(),
  write = vi.fn();
const appointmentId = "11111111-1111-4111-8111-111111111111";
const ownerId = "22222222-2222-4222-8222-222222222222";
const assigneeId = "33333333-3333-4333-8333-333333333333";
const cursor = "44444444-4444-4444-8444-444444444444";
const reminder = {
  id: "reminder-1",
  dueAt: "2026-01-01T00:00:00Z",
  recipientId: ownerId,
  processedAt: null,
  revision: 2,
};
const person = { id: cursor, assigneeId };
const people = { items: [person], revision: 3, ownerId, nextCursor: cursor };
const base = "/api/v1/reminders/appointment/" + appointmentId;
const status = (code: number) => new Response(null, { status: code });
const ok = () => Response.json({ status: "scheduled" });
type Variant = {
  es?: boolean;
  failure?: Response | Error;
  notice?: string;
  inputs?: string[][];
  general?: boolean;
  badId?: boolean;
};
async function replay(
  key: keyof typeof traces,
  {
    es = false,
    failure,
    notice,
    inputs = [
      ["1", "minutes"],
      ["2", "hours"],
      ["365", "days"],
    ],
    general = false,
    badId = false,
  }: Variant = {},
) {
  const onUnauthorized = vi.fn(),
    onClose = vi.fn();
  const ui = await mount(() =>
    ReminderPanel({
      session: { read: get, write } as Parameters<
        typeof ReminderPanel
      >[0]["session"],
      locale: es ? "es-MX" : "en-US",
      appointmentId,
      revision: 3,
      onClose,
      onUnauthorized,
    }),
  );
  const load = es
    ? "Cargar recordatorios y destinatarios"
    : "Load reminders and recipients";
  const recipient = es
    ? "Destinatario (identificador)"
    : "Recipient identifier";
  const review = es ? "Revisar creación" : "Review creation";
  const confirm = es ? "Confirmar creación" : "Confirm creation";
  const close = es ? "Cerrar" : "Close";
  const retry = es ? "Reintentar la misma solicitud" : "Retry the same request";
  const add = es ? "Añadir intervalo" : "Add interval";
  const list = Promise.withResolvers<Response>(),
    submission = Promise.withResolvers<Response>();
  async function success() {
    expect(ui.notice()).toEqual([
      es ? "Operación confirmada." : "Operation confirmed.",
    ]);
    expect(
      ui.button(es ? "Cancelar recordatorio" : "Cancel reminder"),
    ).toBeUndefined();
    expect(ui.button(retry)).toBeUndefined();
    await ui.press(close);
    expect(onClose).toHaveBeenCalledOnce();
  }
  for (const [action] of traces[key]) {
    switch (action) {
      case "load":
        get
          .mockResolvedValueOnce(
            Response.json({
              items: key === "Paged" ? [] : [reminder],
              nextCursor: cursor,
            }),
          )
          .mockReturnValueOnce(list.promise);
        await ui.press(load);
        expect(get.mock.calls).toEqual([[base], [base + "/recipients"]]);
        expect(ui.notice()).toEqual([es ? "Cargando…" : "Loading…"]);
        expect(ui.button(close)?.disabled).toBe(true);
        break;
      case "pageError":
        await act(async () =>
          failure instanceof Error
            ? list.reject(failure)
            : list.resolve(failure!),
        );
        expect(ui.notice()[0]).toContain("Could not load");
        expect(ui.button("For me")).toBeUndefined();
        break;
      case "unauthorized":
        await act(async () => list.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "stale":
        await act(async () =>
          list.resolve(Response.json({ ...people, revision: 2 })),
        );
        await ui.press(review);
        expect(ui.notice()[0]).toContain("appointment changed");
        expect(ui.button(confirm)).toBeUndefined();
        break;
      case "received":
        await act(async () => list.resolve(Response.json(people)));
        expect(ui.field(recipient).value).toBe(ownerId);
        expect(ui.notice()).toEqual([]);
        break;
      case "paginate":
        expect(ui.contents()).toContain("No reminders.");
        get
          .mockResolvedValueOnce(
            Response.json({
              items: [{ ...reminder, processedAt: reminder.dueAt }],
              nextCursor: null,
            }),
          )
          .mockResolvedValueOnce(
            Response.json({
              ...people,
              items: [{ id: ownerId, assigneeId: cursor }],
              nextCursor: null,
            }),
          );
        await ui.press("More reminders");
        expect(get).toHaveBeenLastCalledWith(base + "/page/" + cursor);
        expect(ui.contents()).toContain("Processed");
        expect(ui.button("Cancel reminder")).toBeUndefined();
        await ui.press("More recipients");
        expect(get).toHaveBeenLastCalledWith(
          base + "/recipients/page/" + cursor,
        );
        expect(ui.button("More recipients")).toBeUndefined();
        await ui.press(cursor);
        expect(ui.field(recipient).value).toBe(cursor);
        await ui.press("For me");
        expect(ui.field(recipient).value).toBe(ownerId);
        break;
      case "select":
        await ui.press(assigneeId);
        expect(ui.field(recipient).value).toBe(assigneeId);
        if (badId) await ui.change(recipient, "not-an-id");
        if (general) {
          await ui.press(add);
          await ui.press(es ? "Quitar intervalo 1" : "Remove interval 1");
          await ui.press(
            es
              ? "Usar solo las preferencias generales"
              : "Use general preferences only",
          );
        } else {
          for (const [i, [amount, unit]] of inputs.entries()) {
            await ui.press(add);
            await ui.change((es ? "Cantidad " : "Amount ") + (i + 1), amount);
            const name = {
              minutes: es ? "Minutos" : "Minutes",
              hours: es ? "Horas" : "Hours",
              days: es ? "Días" : "Days",
            }[unit]!;
            if (unit !== "minutes") {
              const control = ui
                .buttons()
                .filter((b) => text(b.children) === name)
                .at(-1)!;
              expect(control.disabled).not.toBe(true);
              await act(async () => control.onPress!());
            }
            expect(ui.button("✓ " + name)).toBeDefined();
          }
          if (inputs.length === 20) expect(ui.button(add)?.disabled).toBe(true);
        }
        expect(write).not.toHaveBeenCalled();
        break;
      case "rejectInput":
        await ui.press(review);
        expect(ui.notice()[0]).toContain("Check the recipient");
        expect(ui.button(confirm)).toBeUndefined();
        break;
      case "review":
        await ui.press(review);
        expect(ui.button(confirm)?.disabled).toBe(false);
        expect(ui.button(close)?.disabled).toBe(true);
        expect(ui.field(recipient)).toMatchObject({ editable: false });
        expect(ui.contents()).toContain(
          general
            ? es
              ? "solo preferencias generales"
              : "general preferences only"
            : es
              ? "1 minutos, 2 horas, 365 días"
              : "1 minutes, 2 hours, 365 days",
        );
        expect(write).not.toHaveBeenCalled();
        break;
      case "back":
        await ui.press(es ? "Volver" : "Back");
        expect(ui.button(close)?.disabled).toBe(false);
        expect(ui.button(confirm)).toBeUndefined();
        break;
      case "cancelExisting":
        await ui.press(es ? "Cancelar recordatorio" : "Cancel reminder");
        expect(ui.contents()).toContain(reminder.id);
        expect(write).not.toHaveBeenCalled();
        break;
      case "confirmCancel":
        write.mockResolvedValueOnce(status(204));
        await ui.press(es ? "Confirmar cancelación" : "Confirm cancellation");
        expect(write).toHaveBeenCalledExactlyOnceWith(
          "/api/v1/reminders/cancel",
          { reminderId: reminder.id },
        );
        await success();
        break;
      case "confirm":
        write.mockReturnValueOnce(submission.promise);
        await ui.press(confirm);
        expect(write).toHaveBeenCalledExactlyOnceWith(
          "/api/v1/reminders/create",
          {
            appointmentId,
            revision: 3,
            recipientId: assigneeId,
            customOffsetMs: general ? [] : [60000, 7200000, 31536000000],
            confirmed: true,
          },
        );
        expect(ui.button(retry)?.disabled).toBe(true);
        break;
      case "scheduled":
        await act(async () => submission.resolve(ok()));
        await success();
        break;
      case "refusal":
      case "uncertain":
        await act(async () =>
          failure instanceof Error
            ? submission.reject(failure)
            : submission.resolve(failure!),
        );
        if (notice) expect(ui.notice()[0]).toContain(notice);
        else expect(onUnauthorized).toHaveBeenCalledOnce();
        if (action === "uncertain") {
          expect(ui.button(retry)?.disabled).toBe(false);
          expect(ui.button(close)?.disabled).toBe(true);
        } else if (notice) {
          expect(ui.button(retry)).toBeUndefined();
          expect(ui.button(close)?.disabled).toBe(false);
        }
        break;
      case "retry":
        write.mockResolvedValueOnce(ok());
        await ui.press(retry);
        expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
        expect(write).toHaveBeenCalledTimes(2);
        await success();
        break;
      default:
        throw Error(action);
    }
  }
  if (!["Removed", "Created", "Resolved", "Refused"].includes(key))
    expect(write).not.toHaveBeenCalled();
}
for (const key of ["SignedOut", "Conflict", "Paged"] as const)
  it("recipient lookup " + key, () => replay(key));
for (const [i, invalid] of [
  { items: null },
  { nextCursor: 5 },
  { nextCursor: "bad" },
  { ownerId: 4 },
  { ownerId: "bad" },
  ...[
    { id: 1 },
    { id: "bad" },
    { assigneeId: null },
    { assigneeId: "bad" },
  ].map((p) => ({ items: [{ ...person, ...p }] })),
].entries()) {
  it("reject recipient page " + i, () =>
    replay("InvalidPage", {
      failure: Response.json({ ...people, ...invalid }),
    }),
  );
}
it("recipient server failure", () =>
  replay("InvalidPage", { failure: status(500) }));
it("recipient timeout", () =>
  replay("InvalidPage", { failure: new Error("timeout") }));
for (const es of [true, false]) {
  for (const key of ["Removed", "Created", "Aborted"] as const)
    it((es ? "es " : "en ") + key, () => replay(key, { es }));
  it((es ? "es " : "en ") + "general", () =>
    replay("Created", { es, general: true }),
  );
}
for (const [i, inputs] of [
  [],
  [["0", "minutes"]],
  [["366", "days"]],
  [["1.1", "hours"]],
  [["9007199254740992", "minutes"]],
  [
    ["60", "minutes"],
    ["1", "hours"],
  ],
  Array.from({ length: 20 }, (_, j) => [String(j), "minutes"]),
].entries()) {
  it("invalid interval " + i, () => replay("Invalid", { inputs }));
}
it("invalid recipient", () =>
  replay("Invalid", { badId: true, general: true }));
for (const [code, notice] of [
  [401, undefined],
  [412, "appointment changed"],
  [400, "Check the recipient"],
  [403, "Check the recipient"],
  [404, "Check the recipient"],
  [409, "limit was exceeded"],
] as const) {
  it("refusal " + code, () =>
    replay("Refused", { failure: status(code), notice }),
  );
}
it("selection exists", () =>
  replay("Refused", {
    failure: Response.json({ code: "ALREADY_CONFIGURED" }, { status: 409 }),
    notice: "already has an initial selection",
  }));
for (const [i, failure] of [
  status(503),
  status(500),
  Response.json({ status: "unknown" }),
  new Error("timeout"),
].entries()) {
  it("repeat identical request " + i, () =>
    replay("Resolved", {
      failure,
      notice: i === 0 ? "Could not complete" : "result could not be confirmed",
    }),
  );
}
