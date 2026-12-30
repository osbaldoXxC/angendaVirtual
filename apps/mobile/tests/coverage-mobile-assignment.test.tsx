import { act, mount, text } from "./coverage-mobile-controls";

import { it, expect, vi } from "vitest";

import { AssignmentReminderConfirmations } from "../src/AssignmentReminderConfirmations";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/assignment.json";

const get = vi.fn(),
  write = vi.fn();
const appointmentId = "11111111-1111-4111-8111-111111111111";
const assignmentId = "22222222-2222-4222-8222-222222222222";
const assigneeId = "33333333-3333-4333-8333-333333333333";
const reminder = {
  id: "44444444-4444-4444-8444-444444444444",
  dueAt: "2027-01-01T10:00:00Z",
};
const item = { assignmentId, assigneeId, reminders: [reminder] };
const data = { items: [item], revision: 3 };
const status = (code: number) => new Response(null, { status: code });
const results = {
  KEEP: "preserved",
  NONE: "without-reminders",
  CONFIGURE: "scheduled",
};
type Variant = {
  es?: boolean;
  failure?: Response;
  mode?: keyof typeof results;
  minutes?: string;
  general?: boolean;
};
async function replay(
  key: keyof typeof traces,
  {
    es = false,
    failure,
    mode = "CONFIGURE",
    minutes = "1, 20",
    general = false,
  }: Variant = {},
) {
  const onUnauthorized = vi.fn(),
    onPendingChange = vi.fn(),
    onChanged = vi.fn();
  const ui = await mount(() =>
    AssignmentReminderConfirmations({
      session: { read: get, write } as Parameters<
        typeof AssignmentReminderConfirmations
      >[0]["session"],
      locale: es ? "es-MX" : "en-US",
      appointmentId,
      revision: 3,
      onUnauthorized,
      onPendingChange,
      onChanged,
    }),
  );
  const load = es
    ? "Consultar confirmaciones pendientes"
    : "Load pending confirmations";
  const review = {
    CONFIGURE: es ? "Revisar recordatorios" : "Review reminders",
    NONE: es ? "Sin recordatorios" : "No reminders",
    KEEP: es ? "Conservar estos avisos" : "Keep these reminders",
  }[mode];
  const confirm = es ? "Confirmar" : "Confirm";
  const back = es ? "Volver" : "Back";
  const retry = es ? "Reintentar" : "Retry";
  const list = Promise.withResolvers<Response>(),
    submission = Promise.withResolvers<Response>();
  for (const [action] of traces[key]) {
    switch (action) {
      case "load":
        get.mockReturnValueOnce(list.promise);
        await ui.press(load);
        expect(get).toHaveBeenCalledExactlyOnceWith(
          "/api/v1/reminders/appointment/" +
            appointmentId +
            "/pending-assignment-confirmations",
        );
        expect(ui.button(load)?.disabled).toBe(true);
        break;
      case "expired":
        await act(async () => list.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "bad":
        await act(async () => list.resolve(failure!));
        expect(ui.button(review)).toBeUndefined();
        expect(ui.notice()[0]).toContain(
          es ? "No se pudo consultar" : "Could not load",
        );
        break;
      case "first":
        await act(async () => list.resolve(Response.json(data)));
        expect(ui.contents()).toContain(assigneeId);
        expect(
          ui.tags("Text").filter((p) => text(p.children) === assigneeId),
        ).toHaveLength(1);
        break;
      case "invalid":
      case "review":
        if (general)
          await ui.press(
            es
              ? "Usar solo preferencias generales"
              : "Use general preferences only",
          );
        else
          await ui.change(
            es ? "Minutos adicionales" : "Additional minutes",
            minutes,
          );
        await ui.press(review);
        expect(write).not.toHaveBeenCalled();
        if (action === "invalid") {
          expect(ui.notice()[0]).toContain(
            es ? "Revisa los intervalos" : "Check offsets",
          );
          expect(onPendingChange).not.toHaveBeenCalled();
          break;
        }
        expect(ui.button(load)?.disabled).toBe(true);
        expect(onPendingChange).toHaveBeenCalledExactlyOnceWith(true);
        expect(ui.contents()).toContain(assigneeId);
        expect(
          ui.tags("Text").filter(
            (p) =>
              text(p.children) ===
              new Intl.DateTimeFormat(es ? "es-MX" : "en-US", {
                dateStyle: "medium",
                timeStyle: "short",
                hour12: true,
              }).format(new Date(reminder.dueAt)),
          ),
        ).toHaveLength(mode === "KEEP" ? 1 : 0);
        expect(ui.contents()).toContain(
          {
            KEEP: es
              ? "conservar los avisos mostrados"
              : "keep the displayed reminders",
            NONE: es ? "sin recordatorios" : "no reminders",
            CONFIGURE: general
              ? es
                ? "solo preferencias generales"
                : "general preferences only"
              : "1, 20",
          }[mode],
        );
        break;
      case "back":
        await ui.press(back);
        expect(onPendingChange).toHaveBeenLastCalledWith(false);
        expect(ui.button(load)?.disabled).toBe(false);
        break;
      case "confirm":
        write.mockReturnValueOnce(submission.promise);
        await ui.press(confirm);
        expect(write).toHaveBeenCalledExactlyOnceWith(
          "/api/v1/reminders/confirm-assignment",
          {
            requestKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
            assignmentId,
            revision: 3,
            mode,
            ...(mode === "KEEP" ? { observedReminders: [reminder] } : {}),
            customOffsetMs:
              mode === "CONFIGURE" && !general ? [60000, 1200000] : [],
            confirmed: true,
          },
        );
        expect(ui.button(back)).toBeUndefined();
        expect(ui.button(retry)?.disabled).toBe(true);
        break;
      case "refusal":
      case "uncertain":
        await act(async () => submission.resolve(failure!));
        if (failure?.status === 401)
          expect(onUnauthorized).toHaveBeenCalledOnce();
        else if (action === "uncertain") {
          expect(ui.notice()[0]).toContain(
            es ? "Resultado incierto" : "Result uncertain",
          );
          expect(ui.button(retry)?.disabled).toBe(false);
          expect(onPendingChange).toHaveBeenCalledTimes(1);
        } else {
          expect(ui.notice()[0]).toContain(
            es ? "La cita cambió" : "The appointment changed",
          );
          expect(ui.button(retry)).toBeUndefined();
          expect(onPendingChange).toHaveBeenLastCalledWith(false);
        }
        break;
      case "accepted":
      case "retry": {
        const response = Response.json({ status: results[mode] });
        if (action === "retry") {
          write.mockResolvedValueOnce(response);
          await ui.press(retry);
          expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
        } else await act(async () => submission.resolve(response));
        expect(onPendingChange).toHaveBeenLastCalledWith(false);
        expect(onChanged).toHaveBeenCalledOnce();
        expect(ui.notice()).toEqual([
          es ? "Selección confirmada." : "Selection confirmed.",
        ]);
        expect(ui.contents()).not.toContain(assigneeId);
        break;
      }
      default:
        throw Error(action);
    }
  }
  if (!["Saved", "Resolved"].includes(key))
    expect(onChanged).not.toHaveBeenCalled();
  if (!["Saved", "Resolved", "Refused"].includes(key))
    expect(write).not.toHaveBeenCalled();
}
it("expired session", () => replay("Expired"));
for (const [i, invalid] of [
  { items: null },
  { revision: 4 },
  ...[
    { assignmentId: "bad" },
    { assigneeId: "bad" },
    { reminders: null },
    { reminders: Array(21).fill(reminder) },
    ...[{ id: null }, { id: "bad" }, { dueAt: 1 }, { dueAt: "bad" }].map(
      (p) => ({ reminders: [{ ...reminder, ...p }] }),
    ),
  ].map((p) => ({ items: [{ ...item, ...p }] })),
].entries())
  it("bad data " + i, () =>
    replay("BadPage", { failure: Response.json({ ...data, ...invalid }) }),
  );
for (const es of [true, false]) {
  const lang = es ? "es " : "en ";
  it(lang + "load failure", () =>
    replay("BadPage", { es, failure: status(500) }),
  );
  it(lang + "back", () => replay("Aborted", { es }));
  it(lang + "general", () => replay("Saved", { es, general: true }));
  for (const mode of ["NONE", "KEEP", "CONFIGURE"] as const) {
    it(lang + mode, () => replay("Saved", { es, mode }));
    it(lang + mode + " mismatched result", () =>
      replay("Resolved", {
        es,
        mode,
        failure: Response.json({
          status: mode === "KEEP" ? "scheduled" : "preserved",
        }),
      }),
    );
  }
  for (const minutes of [
    "",
    "0",
    "1,1",
    "525601",
    "9007199254740992",
    Array(21).fill("1").join(","),
  ])
    it(lang + "invalid " + minutes, () => replay("Invalid", { es, minutes }));
  for (const code of [400, 401, 404, 409, 412])
    it(lang + "refused " + code, () =>
      replay("Refused", { es, failure: status(code) }),
    );
  it(lang + "retry", () => replay("Resolved", { es, failure: status(503) }));
}
