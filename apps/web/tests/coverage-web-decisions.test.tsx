import { act } from "react";
import { it, expect, vi } from "vitest";
import { mount } from "./coverage-web-controls";
import { CivilCancellation } from "../src/CivilCancellation";
import { CivilCompletion } from "../src/CivilCompletion";
import { CivilDeletion } from "../src/CivilDeletion";
import { CivilVisibility } from "../src/CivilVisibility";
import { AppointmentPrivacyDialog } from "../src/AppointmentPrivacyDialog";
import { SharedAcknowledge } from "../src/SharedAcknowledge";
import { SharedComplete } from "../src/SharedComplete";
import { post } from "../src/http";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/decisions.json";
vi.mock("../src/http", () => ({ post: vi.fn() }));
const write = vi.mocked(post);
const id = "11111111-1111-4111-8111-111111111111";
const at = "2026-01-02T10:00:00Z";
const labels = {
  cancel: ["Cancelar cita", "Cancel appointment"],
  complete: ["Marcar realizada", "Mark completed"],
  share: ["Compartir", "Share"],
  privatize: ["Hacer privada", "Make private"],
  delete: ["Eliminar", "Delete"],
  restore: ["Restaurar", "Restore"],
  ack: ["Acusar asignación", "Acknowledge assignment"],
  finish: ["Finalizar mi asignación", "Complete my assignment"],
};
type Operation = keyof typeof labels;
const status = (code: number) => new Response(null, { status: code });
async function replay(
  key: keyof typeof traces,
  operation: Operation,
  es: boolean,
  failure?: Response,
  allDone = false,
) {
  const onUnauthorized = vi.fn(),
    onChanged = vi.fn(),
    onPendingChange = vi.fn(),
    onScopeLost = vi.fn();
  const locale = es ? ("es-MX" as const) : ("en-US" as const);
  const civil = {
    id,
    locale,
    version: 4,
    onChanged,
    onPendingChange,
    onUnauthorized,
  };
  const shared = {
    assignmentId: id,
    locale,
    revision: 4,
    onPendingChange,
    onUnauthorized,
    onScopeLost,
  };
  const ack = operation === "ack",
    finish = operation === "finish",
    assignment = ack || finish;
  const ui = await mount(() => {
    switch (operation) {
      case "cancel":
        return CivilCancellation({ ...civil, operation });
      case "complete":
        return CivilCompletion({ ...civil, operation });
      case "delete":
      case "restore":
        return CivilDeletion({ ...civil, operation });
      case "share":
      case "privatize":
        return CivilVisibility({ ...civil, operation });
      case "ack":
        return SharedAcknowledge({ ...shared, onAcknowledged: onChanged });
      case "finish":
        return SharedComplete({ ...shared, onCompleted: onChanged });
    }
  });
  const start = labels[operation][es ? 0 : 1];
  const confirm = ack
    ? es
      ? "Confirmar acuse"
      : "Confirm acknowledgment"
    : finish
      ? es
        ? "Confirmar finalización"
        : "Confirm completion"
      : es
        ? "Confirmar"
        : "Confirm";
  const back = es ? "Volver" : "Back";
  const retry = ack
    ? es
      ? "Reintentar el mismo acuse"
      : "Retry the same acknowledgment"
    : finish
      ? es
        ? "Reintentar la misma finalización"
        : "Retry the same completion"
      : es
        ? "Reintentar la misma solicitud"
        : "Retry the same request";
  const address = assignment
    ? "/api/v1/assignments/" + id + "/" + (ack ? "acknowledge" : "complete")
    : "/api/v1/appointments/civil/" + id + "/" + operation;
  const result = ack
    ? { revision: 4, acknowledgedAt: at }
    : finish
      ? { revision: 4, completedAt: at, appointmentCompleted: allDone }
      : { version: operation === "complete" ? 4 : 5 };
  const request = Promise.withResolvers<Response>(),
    repeat = Promise.withResolvers<Response>();
  for (const [action] of traces[key]) {
    switch (action) {
      case "ask":
        await ui.press(start);
        if (operation === "share") {
          expect(ui.button(confirm)?.disabled).toBe(true);
          await act(async () =>
            ui.child(AppointmentPrivacyDialog)!.onChoose!("all"),
          );
        }
        expect(ui.button(confirm)).toBeDefined();
        expect(write).not.toHaveBeenCalled();
        break;
      case "back":
        await ui.press(back);
        expect(ui.button(start)).toBeDefined();
        expect(onPendingChange).not.toHaveBeenCalled();
        break;
      case "missingKey":
        vi.stubGlobal("crypto", undefined);
        await ui.press(confirm);
        expect(ui.contents()).toContain(
          es ? "No hay clave segura" : "A secure key is unavailable",
        );
        expect(onPendingChange).not.toHaveBeenCalled();
        break;
      case "confirm":
        write.mockReturnValueOnce(request.promise);
        await ui.press(confirm);
        expect(write).toHaveBeenCalledExactlyOnceWith(
          address,
          assignment
            ? ack
              ? { revision: 4 }
              : { revision: 4, confirmed: true }
            : {
                requestKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
                baseVersion: 4,
                confirmed: true,
              },
        );
        expect(onPendingChange).toHaveBeenCalledExactlyOnceWith(true);
        expect(ui.button(retry)?.disabled).toBe(true);
        expect(ui.button(back)).toBeUndefined();
        break;
      case "accepted":
      case "success":
        await act(async () =>
          (action === "accepted" ? request : repeat).resolve(
            Response.json(result),
          ),
        );
        expect(onPendingChange).toHaveBeenLastCalledWith(false);
        if (finish)
          expect(onChanged).toHaveBeenCalledExactlyOnceWith(at, allDone);
        else expect(onChanged).toHaveBeenCalledOnce();
        expect(ui.button(start)).toBeDefined();
        break;
      case "unauthorized":
        await act(async () => request.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "refusal":
        await act(async () => request.resolve(failure!));
        expect(onPendingChange).toHaveBeenLastCalledWith(false);
        expect(ui.button(retry)).toBeUndefined();
        if (assignment) expect(onScopeLost).toHaveBeenCalledOnce();
        else
          expect(ui.contents()).toContain(
            es ? "La cita cambió" : "The appointment changed",
          );
        break;
      case "uncertain":
        await act(async () => request.resolve(failure!));
        expect(onPendingChange).toHaveBeenCalledTimes(1);
        expect(onChanged).not.toHaveBeenCalled();
        expect(ui.contents()).toContain(es ? "Reintenta" : "Retry");
        expect(ui.button(retry)?.disabled).toBe(false);
        break;
      case "retry":
        write.mockReturnValueOnce(repeat.promise);
        await ui.press(retry);
        expect(write).toHaveBeenCalledTimes(2);
        expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
        break;
      default:
        throw Error(action);
    }
  }
  if (key === "Aborted" || key === "Unavailable")
    expect(write).not.toHaveBeenCalled();
  if (key !== "Saved" && key !== "Resolved")
    expect(onChanged).not.toHaveBeenCalled();
  if (key !== "Expired") expect(onUnauthorized).not.toHaveBeenCalled();
  if (key !== "Refused" || !assignment)
    expect(onScopeLost).not.toHaveBeenCalled();
}
for (const op of Object.keys(labels) as Operation[]) {
  const shared = op === "ack" || op === "finish";
  for (const es of [true, false]) {
    const name = op + (es ? " es " : " en ");
    for (const key of ["Saved", "Aborted", "Expired"] as const)
      it(name + key, () => replay(key, op, es, undefined, es));
    if (!shared) it(name + "no key", () => replay("Unavailable", op, es));
    for (const code of [400, 404, 409, 412])
      it(name + code, () => replay("Refused", op, es, status(code)));
    it(name + "server retry", () => replay("Resolved", op, es, status(503)));
    it(name + "invalid receipt", () =>
      replay(
        "Resolved",
        op,
        es,
        Response.json(
          shared ? { revision: 3 } : { version: op === "complete" ? 5 : 4 },
        ),
      ),
    );
  }
  const invalid =
    op === "ack"
      ? [
          { revision: 4, acknowledgedAt: 1 },
          { revision: 4, acknowledgedAt: "bad" },
        ]
      : op === "finish"
        ? [
            { revision: 4, completedAt: 1 },
            { revision: 4, completedAt: "bad" },
            { revision: 4, completedAt: at, appointmentCompleted: 1 },
          ]
        : [{ version: 4.5 }];
  for (const [i, receipt] of invalid.entries())
    it(op + " malformed " + i, () =>
      replay("Resolved", op, false, Response.json(receipt)),
    );
}
