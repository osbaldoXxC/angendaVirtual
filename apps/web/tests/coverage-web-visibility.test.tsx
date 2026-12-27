import { act } from "react";
import { it, expect, vi } from "vitest";
import { mount } from "./coverage-web-controls";
import { ShareAppointment } from "../src/ShareAppointment";
import { AppointmentPrivacyDialog } from "../src/AppointmentPrivacyDialog";
import { PrivatizeAppointment } from "../src/PrivatizeAppointment";
import { getWithSession, post } from "../src/http";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/visibility.json";
vi.mock("../src/http", () => ({ getWithSession: vi.fn(), post: vi.fn() }));
const get = vi.mocked(getWithSession),
  write = vi.mocked(post);
const appointmentId = "11111111-1111-4111-8111-111111111111";
const assigneeId = "22222222-2222-4222-8222-222222222222";
const preview = {
  version: 3,
  impactToken: "a".repeat(64),
  removedAssignments: [{ id: "assignment", alias: "Luna", assigneeId }],
};
const status = (code: number) => new Response(null, { status: code });
const base = "/api/v1/appointments/" + appointmentId;
async function replay(
  key: keyof typeof traces,
  makePrivate: boolean,
  es: boolean,
  failure?: Response | Error,
) {
  const onClose = vi.fn(),
    onUnauthorized = vi.fn(),
    onChanged = vi.fn();
  const locale = es ? ("es-MX" as const) : ("en-US" as const);
  const props = { locale, appointmentId, onClose, onUnauthorized, onChanged };
  const impact = Promise.withResolvers<Response>(),
    submission = Promise.withResolvers<Response>();
  if (makePrivate) get.mockReturnValueOnce(impact.promise);
  const ui = await mount(() =>
    makePrivate
      ? PrivatizeAppointment(props)
      : ShareAppointment({ ...props, version: 3 }),
  );
  const confirm = makePrivate
    ? es
      ? "Confirmar y hacer privada"
      : "Confirm and make private"
    : es
      ? "Confirmar y compartir"
      : "Confirm and share";
  const close = es ? "Cerrar" : "Close",
    retry = es ? "Reintentar la misma solicitud" : "Retry the same request",
    review = es ? "Revisar impacto nuevamente" : "Review impact again";
  for (const [action] of traces[key]) {
    switch (action) {
      case "open":
        if (makePrivate) {
          expect(get).toHaveBeenCalledExactlyOnceWith(
            base + "/privatization-preview",
          );
          expect(ui.button(confirm)).toBeUndefined();
          expect(ui.button(close)?.disabled).toBe(true);
        } else {
          expect(get).not.toHaveBeenCalled();
          expect(ui.button(confirm)?.disabled).toBe(true);
          await act(async () =>
            ui.child(AppointmentPrivacyDialog)!.onChoose!("all"),
          );
        }
        break;
      case "previewFail":
      case "previewDenied":
        await act(async () =>
          failure instanceof Error
            ? impact.reject(failure)
            : impact.resolve(failure!),
        );
        expect(ui.button(confirm)).toBeUndefined();
        expect(write).not.toHaveBeenCalled();
        if (action === "previewFail") {
          expect(ui.button(review)).toBeDefined();
          expect(ui.notice()).toHaveLength(1);
        } else if ((failure as Response).status === 401)
          expect(onUnauthorized).toHaveBeenCalledOnce();
        else
          expect(ui.notice()[0]).toContain(
            es ? "ya no está disponible" : "no longer available",
          );
        break;
      case "review":
        if (makePrivate) {
          await act(async () => impact.resolve(Response.json(preview)));
          expect(ui.contents()).toContain("Luna");
          expect(ui.contents()).not.toContain(assigneeId);
          expect(ui.tags("li")).toHaveLength(1);
        }
        expect(ui.button(confirm)?.disabled).toBe(false);
        expect(write).not.toHaveBeenCalled();
        break;
      case "missingKey":
        vi.stubGlobal("crypto", undefined);
        await ui.press(confirm);
        expect(ui.notice()[0]).toContain(
          es ? "clave segura" : "secure request key",
        );
        expect(write).not.toHaveBeenCalled();
        await ui.press(close);
        expect(onClose).toHaveBeenCalledOnce();
        break;
      case "confirm":
        write.mockReturnValueOnce(submission.promise);
        await ui.press(confirm);
        expect(write).toHaveBeenCalledExactlyOnceWith(
          base + (makePrivate ? "/privatize" : "/share"),
          {
            baseVersion: 3,
            confirmed: true,
            requestKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
            ...(makePrivate ? { impactToken: preview.impactToken } : {}),
          },
        );
        expect(ui.button(close)?.disabled).toBe(true);
        break;
      case "expired":
        await act(async () => submission.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "conflict":
      case "refuse":
        await act(async () => submission.resolve(failure as Response));
        expect(ui.button(confirm)).toBeUndefined();
        expect(ui.button(retry)).toBeUndefined();
        expect(ui.contents()).not.toContain(assigneeId);
        expect(ui.notice()[0]).toContain(
          action === "conflict"
            ? es
              ? "cambió"
              : "changed"
            : es
              ? "ya no está disponible"
              : "no longer available",
        );
        if (key !== "Updated") {
          await ui.press(close);
          expect(onClose).toHaveBeenCalledOnce();
        }
        break;
      case "recheck":
        get.mockResolvedValueOnce(
          Response.json({
            version: 4,
            impactToken: "b".repeat(64),
            removedAssignments: [],
          }),
        );
        await ui.press(review);
        expect(get).toHaveBeenCalledTimes(2);
        expect(ui.contents()).toContain(
          es ? "No se retirarán" : "No assistant assignments",
        );
        expect(write).toHaveBeenCalledTimes(1);
        break;
      case "confirmAgain":
        write.mockResolvedValueOnce(Response.json({ version: 5 }));
        await ui.press(confirm);
        expect(write).toHaveBeenLastCalledWith(base + "/privatize", {
          baseVersion: 4,
          confirmed: true,
          impactToken: "b".repeat(64),
          requestKey: expect.any(String),
        });
        expect(write.mock.calls[1][1]).not.toMatchObject({
          requestKey: (write.mock.calls[0][1] as { requestKey: string })
            .requestKey,
        });
        expect(onChanged).toHaveBeenCalledOnce();
        break;
      case "uncertain":
        await act(async () =>
          failure instanceof Error
            ? submission.reject(failure)
            : submission.resolve(failure!),
        );
        expect(ui.button(retry)?.disabled).toBe(false);
        expect(ui.button(close)?.disabled).toBe(true);
        expect(onChanged).not.toHaveBeenCalled();
        break;
      case "accepted":
      case "retry":
        if (action === "retry") {
          write.mockResolvedValueOnce(Response.json({ version: 4 }));
          await ui.press(retry);
          expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
        } else
          await act(async () =>
            submission.resolve(Response.json({ version: 4 })),
          );
        expect(onChanged).toHaveBeenCalledOnce();
        break;
      default:
        throw Error(action);
    }
  }
  if (!["Updated", "Saved", "Resolved"].includes(key))
    expect(onChanged).not.toHaveBeenCalled();
}
for (const es of [true, false]) {
  const lang = es ? "es " : "en ";
  for (const makePrivate of [true, false]) {
    const name = lang + (makePrivate ? "private " : "share ");
    for (const key of ["NoKey", "Saved", "Expired"] as const)
      it(name + key, () => replay(key, makePrivate, es));
    for (const code of [400, 403, 404, 409, 412])
      it(name + "rejection " + code, () =>
        replay(
          code === 409 || code === 412 ? "Conflict" : "Refused",
          makePrivate,
          es,
          status(code),
        ),
      );
    for (const [i, failure] of [
      status(503),
      status(500),
      new Error("timeout"),
      Response.json({ version: 3 }),
      Response.json({ version: 3.5 }),
    ].entries())
      it(name + "retry " + i, () =>
        replay("Resolved", makePrivate, es, failure),
      );
  }
  for (const code of [401, 404])
    it(lang + "preview denied " + code, () =>
      replay("Unavailable", true, es, status(code)),
    );
  it(lang + "refresh impact", () => replay("Updated", true, es, status(412)));
}
for (const [i, failure] of [
  status(503),
  status(409),
  new Error("timeout"),
  ...[
    { version: 0 },
    { version: 0.5 },
    { impactToken: "bad" },
    { impactToken: 1 },
    { removedAssignments: null },
    { removedAssignments: [{ id: 1, assigneeId }] },
    { removedAssignments: [{ id: "a", assigneeId: null }] },
  ].map((x) => Response.json({ ...preview, ...x })),
].entries())
  it("invalid preview " + i, () => replay("Error", true, false, failure));
