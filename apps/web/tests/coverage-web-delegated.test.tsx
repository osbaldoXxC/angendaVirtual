import { act } from "react";
import { it, expect, vi } from "vitest";
import { mount } from "./coverage-web-controls";
import { AppointmentSchedule } from "../src/AppointmentSchedule";
import { DelegatedCreate } from "../src/DelegatedCreate";
import { CreateCategorySelector } from "../src/CreateCategorySelector";
import { CustomModalitySelector } from "../src/CustomModalitySelector";
import { post } from "../src/http";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/delegated.json";
vi.mock("../src/http", () => ({ post: vi.fn() }));
const write = vi.mocked(post);
const ownerId = "11111111-1111-4111-8111-111111111111",
  category = "22222222-2222-4222-8222-222222222222",
  custom = "33333333-3333-4333-8333-333333333333";
const status = (code: number) => new Response(null, { status: code });
const base = "/api/v1/appointments/delegated/" + ownerId;
const values = {
  title: "Consulta",
  reason: "Control",
  place: "Sala",
  timeZone: "America/Guatemala",
  startsAt: "2030-03-01T09:00:00-06:00",
};
const labels = {
  title: ["Título", "Title"],
  reason: ["Motivo", "Reason"],
  place: ["Lugar", "Place"],
  timeZone: ["Zona horaria", "Time zone"],
};
const endsAt = "2030-03-01T10:00:00-06:00";
async function replay(
  key: keyof typeof traces,
  es: boolean,
  mode = "VIRTUAL",
  omit = "",
  failure?: Response,
) {
  const onUnauthorized = vi.fn(),
    onCreated = vi.fn();
  const ui = await mount(() =>
    DelegatedCreate({
      locale: es ? "es-MX" : "en-US",
      ownerId,
      onUnauthorized,
      onCreated,
    }),
  );
  const open = es
      ? "Crear cita para este propietario"
      : "Create appointment for this owner",
    create = es ? "Crear cita" : "Create appointment",
    retry = es ? "Reintentar la misma solicitud" : "Retry the same request",
    confirm = es
      ? "Confirmar cruce y continuar"
      : "Confirm overlap and continue";
  const submission = Promise.withResolvers<Response>(),
    second = Promise.withResolvers<Response>();
  for (const [action] of traces[key]) {
    switch (action) {
      case "open":
        await ui.press(open);
        expect(ui.button(create)).toBeDefined();
        break;
      case "fill":
        for (const [k, v] of Object.entries(values)) {
          if (k === "startsAt") continue;
          await ui.change(
            labels[k as keyof typeof labels][es ? 0 : 1],
            omit === k ? "" : v,
          );
        }
        await act(async () =>
          ui.child(AppointmentSchedule)!.change({
            day: "2030-03-01",
            from: omit === "startsAt" ? "" : "09:00",
            until: es && omit !== "startsAt" ? "10:00" : "",
            endDay: "",
          }),
        );
        await ui.change(es ? "Modalidad" : "Modality", mode);
        await ui.change(es ? "Prioridad" : "Priority", "URGENT");
        if (es) {
          await act(async () =>
            ui.child(CreateCategorySelector)!.onChange([category]),
          );
        }
        if (mode === "CUSTOM" && omit !== "custom")
          await act(async () =>
            ui.child(CustomModalitySelector)!.onChange(custom),
          );
        if (mode === "PHONE")
          await ui.change(
            es ? "Teléfono" : "Phone number",
            omit === "contact" ? " " : " 1234 ",
          );
        if (mode === "VIRTUAL")
          await ui.change(
            es ? "Enlace de reunión" : "Meeting link",
            omit === "contact" ? " " : " https://example.test/a ",
          );
        if (mode === "IN_PERSON" && omit !== "address")
          await ui.change(es ? "Dirección" : "Address", "Calle 1");
        expect(write).not.toHaveBeenCalled();
        break;
      case "invalid":
        await ui.press(create);
        expect(ui.notice()[0]).toContain(
          es ? "Completa" : "Complete the required",
        );
        expect(write).not.toHaveBeenCalled();
        break;
      case "send":
        write.mockReturnValueOnce(submission.promise);
        await ui.press(create);
        expect(write).toHaveBeenCalledExactlyOnceWith(
          omit === "startsAt"
            ? "/api/v1/appointments/delegated-civil/" + ownerId
            : base,
          {
            requestKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
            ...Object.fromEntries(
              Object.entries(values).filter(
                ([key]) =>
                  omit !== "startsAt" ||
                  !["timeZone", "startsAt"].includes(key),
              ),
            ),
            ...(omit === "place" ? { place: "" } : {}),
            ...(omit === "startsAt"
              ? { type: "DATE_ONLY", startDate: "2030-03-01" }
              : {}),
            modality: mode,
            priority: "URGENT",
            ...(es
              ? {
                  ...(omit === "startsAt" ? {} : { endsAt }),
                  categoryIds: [category],
                }
              : {}),
            ...(mode === "CUSTOM" ? { customModalityId: custom } : {}),
            ...(mode === "IN_PERSON" && omit !== "address"
              ? { address: "Calle 1" }
              : {}),
            meetingLink:
              mode === "VIRTUAL" && !omit ? "https://example.test/a" : null,
            phoneNumber: mode === "PHONE" && !omit ? "1234" : null,
          },
        );
        expect(ui.button(open)?.disabled).toBe(true);
        break;
      case "expired":
        await act(async () => submission.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "conflict":
        await act(async () => submission.resolve(failure!));
        expect(ui.notice()[0]).toContain(
          failure!.status === 409
            ? es
              ? "conflicto"
              : "conflicts"
            : es
              ? "Revisa"
              : "Check the details",
        );
        expect(ui.button(retry)).toBeUndefined();
        expect(ui.button(confirm)).toBeUndefined();
        break;
      case "overlap":
        await act(async () =>
          submission.resolve(
            Response.json(
              {
                code: "OVERLAP_CONFIRMATION_REQUIRED",
                confirmationToken: "preview-1",
              },
              { status: 409 },
            ),
          ),
        );
        expect(ui.notice()[0]).toContain(
          es ? "Hay un cruce" : "There is an overlap",
        );
        expect(write).toHaveBeenCalledTimes(1);
        expect(onCreated).not.toHaveBeenCalled();
        break;
      case "confirm":
        write.mockReturnValueOnce(second.promise);
        await ui.press(confirm);
        expect(write).toHaveBeenLastCalledWith(base, {
          ...(write.mock.calls[0][1] as object),
          overlapConfirmation: "preview-1",
        });
        break;
      case "uncertain":
        await act(async () => submission.resolve(failure!));
        expect(ui.notice()[0]).toContain(
          es ? "Resultado no confirmado" : "Result not confirmed",
        );
        expect(ui.button(retry)?.disabled).toBe(false);
        break;
      case "saved":
      case "accepted":
      case "retry": {
        const receipt = Response.json(
          { id: category },
          { status: action === "saved" ? 201 : 200 },
        );
        if (action === "retry") {
          write.mockResolvedValueOnce(receipt);
          await ui.press(retry);
          expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
        } else
          await act(async () =>
            (action === "saved" ? submission : second).resolve(receipt),
          );
        expect(onCreated).toHaveBeenCalledOnce();
        expect(ui.notice()).toEqual([
          es ? "Cita compartida creada." : "Shared appointment created.",
        ]);
        expect(ui.button(open)?.disabled).toBe(false);
        break;
      }
      default:
        throw Error(action);
    }
  }
  if (!["Accepted", "Saved", "Resolved"].includes(key))
    expect(onCreated).not.toHaveBeenCalled();
}
for (const es of [true, false]) {
  const lang = es ? "es " : "en ";
  for (const key of ["Expired", "Accepted"] as const)
    it(lang + key, () => replay(key, es));
  for (const mode of ["PHONE", "VIRTUAL", "CUSTOM", "IN_PERSON"])
    it(lang + mode, () => replay("Saved", es, mode));
  for (const mode of ["PHONE", "VIRTUAL"])
    it(lang + "empty " + mode, () => replay("Saved", es, mode, "contact"));
  for (const omit of ["place", "startsAt", "address"])
    it(lang + "optional " + omit, () => replay("Saved", es, "IN_PERSON", omit));
  for (const omit of ["title", "reason", "timeZone", "custom"])
    it(lang + "missing " + omit, () =>
      replay("Invalid", es, omit === "custom" ? "CUSTOM" : "IN_PERSON", omit),
    );
  for (const code of [400, 404, 409])
    it(lang + code, () => replay("Conflict", es, "PHONE", "", status(code)));
  for (const [i, failure] of [status(503), Response.json({ id: 3 })].entries())
    it(lang + "retry " + i, () => replay("Resolved", es, "PHONE", "", failure));
}
