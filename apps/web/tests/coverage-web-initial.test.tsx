import { act } from "react";
import { it, expect, vi } from "vitest";
import { mount } from "./coverage-web-controls";
import { InitialReminders } from "../src/InitialReminders";
import { getWithSession, post } from "../src/http";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/initial.json";
vi.mock("../src/http", () => ({ getWithSession: vi.fn(), post: vi.fn() }));
const get = vi.mocked(getWithSession),
  write = vi.mocked(post);
const appointmentId = "11111111-1111-4111-8111-111111111111";
const ownerId = "22222222-2222-4222-8222-222222222222";
const assigneeId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const cursor = "44444444-4444-4444-8444-444444444444";
const other = "55555555-5555-4555-8555-555555555555";
const person = { id: cursor, assigneeId: assigneeId.toUpperCase() };
const page = { items: [person], revision: 3, ownerId, nextCursor: cursor };
const next = {
  ...page,
  items: [{ id: other, assigneeId: cursor }],
  nextCursor: null,
};
const base = "/api/v1/reminders/appointment/" + appointmentId + "/recipients";
const status = (code: number) => new Response(null, { status: code });
const ok = () => Response.json({ status: "scheduled" });
type Variant = {
  es?: boolean;
  failure?: Response;
  notice?: string;
  minutes?: string;
  general?: boolean;
  unselect?: boolean;
};
async function replay(
  key: keyof typeof traces,
  {
    es = false,
    failure,
    notice,
    minutes = "1, 525600",
    general = false,
    unselect = false,
  }: Variant = {},
) {
  const onUnauthorized = vi.fn(),
    onPendingChange = vi.fn(),
    onChanged = vi.fn();
  const ui = await mount(() =>
    InitialReminders({
      locale: es ? "es-MX" : "en-US",
      appointmentId,
      revision: 3,
      onUnauthorized,
      onPendingChange,
      onChanged,
    }),
  );
  const load = es ? "Cargar destinatarios" : "Load recipients";
  const more = es ? "Cargar más destinatarios" : "Load more recipients";
  const owner = es ? "Para mí" : "For me";
  const review = es ? "Revisar selección" : "Review selection";
  const confirm = es ? "Confirmar selección" : "Confirm selection";
  const back = es ? "Volver" : "Back";
  const retry = es ? "Reintentar la misma solicitud" : "Retry the same request";
  const list = Promise.withResolvers<Response>(),
    submission = Promise.withResolvers<Response>();
  for (const [action] of traces[key]) {
    switch (action) {
      case "fetchFirst":
        get.mockReturnValueOnce(list.promise);
        await ui.press(load);
        expect(get).toHaveBeenCalledExactlyOnceWith(base);
        expect(ui.button(review)?.disabled).toBe(true);
        break;
      case "expired":
        await act(async () => list.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "bad":
      case "inconsistent":
        if (action === "bad") await act(async () => list.resolve(failure!));
        else {
          get.mockResolvedValueOnce(failure!);
          await ui.press(more);
        }
        expect(ui.button(review)?.disabled).toBe(true);
        expect(ui.notice()[0]).toContain(
          es ? "No se pudo cargar" : "Could not load",
        );
        break;
      case "first":
        await act(async () => list.resolve(Response.json(page)));
        expect(ui.field(owner).checked).toBe(true);
        expect(ui.field(person.assigneeId).checked).toBe(true);
        expect(ui.button(review)?.disabled).toBe(true);
        break;
      case "last":
        get.mockResolvedValueOnce(Response.json(next));
        await ui.press(more);
        expect(get).toHaveBeenLastCalledWith(base + "/page/" + cursor);
        expect(ui.button(review)?.disabled).toBe(false);
        expect(ui.field(cursor).checked).toBe(true);
        break;
      case "edit":
        await ui.change(owner, "");
        expect(ui.field(owner).checked).toBe(false);
        await ui.change(cursor, "");
        if (unselect) await ui.change(person.assigneeId, "");
        else await ui.change(cursor, "");
        if (general)
          await ui.change(
            es
              ? "Usar solo preferencias generales"
              : "Use general preferences only",
            "",
          );
        else
          await ui.change(
            es ? "Minutos adicionales" : "Additional minutes",
            minutes,
          );
        break;
      case "invalid":
        await ui.press(review);
        expect(ui.notice()[0]).toContain(notice);
        expect(ui.button(confirm)).toBeUndefined();
        break;
      case "review":
        await ui.press(review);
        expect(ui.contents()).toContain(assigneeId + ", " + cursor);
        expect(ui.contents()).toContain(
          general
            ? es
              ? "ninguno"
              : "none"
            : es
              ? "1, 525600 minutos"
              : "1, 525600 minutes",
        );
        expect(ui.field(owner).disabled).toBe(true);
        expect(write).not.toHaveBeenCalled();
        break;
      case "back":
        await ui.press(back);
        expect(ui.field(owner).disabled).toBe(false);
        expect(ui.button(review)?.disabled).toBe(false);
        break;
      case "confirm":
        write.mockReturnValueOnce(submission.promise);
        await ui.press(confirm);
        expect(write).toHaveBeenCalledExactlyOnceWith(
          "/api/v1/reminders/initial",
          {
            requestKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
            appointmentId,
            revision: 3,
            recipientIds: [assigneeId, cursor],
            observedRecipientIds: [ownerId, assigneeId, cursor],
            customOffsetMs: general ? [] : [60000, 31536000000],
            confirmed: true,
          },
        );
        expect(onPendingChange).toHaveBeenCalledExactlyOnceWith(true);
        expect(ui.button(back)).toBeUndefined();
        break;
      case "refusal":
      case "uncertain":
        await act(async () => submission.resolve(failure!));
        if (notice) expect(ui.notice()[0]).toContain(notice);
        else expect(onUnauthorized).toHaveBeenCalledOnce();
        if (action === "uncertain") {
          expect(ui.button(retry)?.disabled).toBe(false);
          expect(onPendingChange).toHaveBeenCalledTimes(1);
        } else if (notice) {
          expect(ui.button(review)?.disabled).toBe(true);
          expect(onPendingChange).toHaveBeenLastCalledWith(false);
        }
        break;
      case "scheduled":
      case "retry":
        if (action === "retry") {
          write.mockResolvedValueOnce(ok());
          await ui.press(retry);
          expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
        } else await act(async () => submission.resolve(ok()));
        expect(onPendingChange).toHaveBeenLastCalledWith(false);
        expect(onChanged).toHaveBeenCalledOnce();
        expect(ui.notice()).toEqual([
          es ? "Selección inicial confirmada." : "Initial selection confirmed.",
        ]);
        expect(ui.button(review)?.disabled).toBe(true);
        break;
      default:
        throw Error(action);
    }
  }
  if (!["Created", "Resolved"].includes(key))
    expect(onChanged).not.toHaveBeenCalled();
  if (!["Created", "Resolved", "Refused"].includes(key))
    expect(write).not.toHaveBeenCalled();
}
it("expired session", () => replay("Expired"));
for (const [i, invalid] of [
  { ownerId: 4 },
  { ownerId: "bad" },
  { revision: 4 },
  { items: null },
  { nextCursor: 1 },
  { nextCursor: "bad" },
  { items: [null] },
  { items: [person, person] },
  ...[
    { id: 1 },
    { id: "bad" },
    { assigneeId: null },
    { assigneeId: "bad" },
    { assigneeId: ownerId },
  ].map((p) => ({ items: [{ ...person, ...p }] })),
].entries())
  it("invalid first page " + i, () =>
    replay("BadPage", { failure: Response.json({ ...page, ...invalid }) }),
  );
for (const [i, invalid] of [
  { ownerId: other },
  { items: [{ id: cursor, assigneeId: other }] },
  { items: [{ id: other, assigneeId }] },
].entries())
  it("inconsistent next page " + i, () =>
    replay("Discarded", { failure: Response.json({ ...next, ...invalid }) }),
  );
for (const es of [true, false]) {
  const lang = es ? "es " : "en ";
  it(lang + "load failure", () =>
    replay("BadPage", { es, failure: status(500) }),
  );
  it(lang + "back", () => replay("Aborted", { es }));
  for (const general of [true, false])
    it(lang + "submit general=" + general, () =>
      replay("Created", { es, general }),
    );
  it(lang + "no recipients", () =>
    replay("Invalid", {
      es,
      unselect: true,
      notice: es ? "Carga todos" : "Load all",
    }),
  );
  it(lang + "repeated", () =>
    replay("Invalid", {
      es,
      minutes: "1,01",
      notice: es ? "No repitas" : "Do not repeat",
    }),
  );
  for (const minutes of [
    "",
    "0",
    "1.5",
    "525601",
    "9007199254740992",
    Array(21).fill("1").join(","),
  ])
    it(lang + "invalid " + minutes, () =>
      replay("Invalid", {
        es,
        minutes,
        notice: es ? "Revisa los minutos" : "Check the minutes",
      }),
    );
  for (const code of [400, 404, 412])
    it(lang + "stale " + code, () =>
      replay("Refused", {
        es,
        failure: status(code),
        notice: es ? "La cita" : "Appointment",
      }),
    );
  it(lang + "conflict", () =>
    replay("Refused", {
      es,
      failure: status(409),
      notice: es ? "La selección" : "The selection",
    }),
  );
  it(lang + "configured", () =>
    replay("Refused", {
      es,
      failure: Response.json({ code: "ALREADY_CONFIGURED" }, { status: 409 }),
      notice: es ? "Esta cita" : "This appointment",
    }),
  );
  it(lang + "unauthorized", () =>
    replay("Refused", { es, failure: status(401) }),
  );
  for (const [i, failure] of [
    status(503),
    Response.json({ status: "unknown" }),
  ].entries())
    it(lang + "retry " + i, () =>
      replay("Resolved", {
        es,
        failure,
        notice: es ? "Resultado no confirmado" : "Result unconfirmed",
      }),
    );
}
