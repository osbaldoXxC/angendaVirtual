import { act, mount, text } from "./coverage-mobile-controls";

import { it, expect, vi } from "vitest";

import { CivilAppointments } from "../src/CivilAppointments";
import { SharedCivilDetail } from "../src/SharedCivilDetail";
import { RecurrencePreview } from "../src/RecurrencePreview";
import { CreateCategorySelector } from "../src/CreateCategorySelector";
import { CustomModalitySelector } from "../src/CustomModalitySelector";
import { CivilEdit } from "../src/CivilEdit";
import { CivilDates } from "../src/CivilDates";
import { CivilCompletion } from "../src/CivilCompletion";
import { CivilCancellation } from "../src/CivilCancellation";
import { CivilVisibility } from "../src/CivilVisibility";
import { CivilDeletion } from "../src/CivilDeletion";
import { CivilDeleted } from "../src/CivilDeleted";
import { HistoricalCorrection } from "../src/HistoricalCorrection";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/appointments.json";

const get = vi.fn(),
  write = vi.fn();
const calendarId = "11111111-1111-4111-8111-111111111111";
const owner = "22222222-2222-4222-8222-222222222222";
const category = "33333333-3333-4333-8333-333333333333";
const custom = "44444444-4444-4444-8444-444444444444";
const startDate = "2030-03-01",
  endDate = "2030-03-02";
const row = {
  id: "visit",
  title: "Revisión",
  reason: "Anual",
  place: "Clínica",
  version: 2,
  type: "ALL_DAY",
  startDate,
  endDate,
  busy: true,
  categoryNames: ["Salud"],
  visibility: "PRIVATE",
  customModalityName: "Especial",
};
const status = (code: number) => new Response(null, { status: code });
const empty = () => Response.json({ items: [], nextCursor: null });
type Variant = {
  es?: boolean;
  shared?: boolean;
  mode?: string;
  omit?: string;
  failure?: Response;
  source?: string;
  allDay?: boolean;
};
async function replay(
  key: keyof typeof traces,
  {
    es = false,
    shared = false,
    mode = "VIRTUAL",
    omit = "",
    failure,
    source = "edit",
    allDay = true,
  }: Variant = {},
) {
  const onUnauthorized = vi.fn();
  const ui = await mount(() =>
    CivilAppointments({
      session: { read: get, write } as Parameters<
        typeof CivilAppointments
      >[0]["session"],
      locale: es ? "es-MX" : "en-US",
      calendarId,
      ownerId: shared ? owner : undefined,
      onUnauthorized,
    }),
  );
  const load = es ? "Consultar" : "Load",
    more = es ? "Cargar más" : "Load more";
  const create = es ? "Crear cita" : "Create appointment",
    retry = es ? "Reintentar la misma solicitud" : "Retry the same request";
  const base =
    (shared
      ? "/api/v1/shared-agendas/" + owner + "/civil/"
      : "/api/v1/appointments/civil/range/") +
    startDate +
    "/2030-04-01";
  const list = Promise.withResolvers<Response>(),
    submission = Promise.withResolvers<Response>();
  const link = "https://example.test/room";
  for (const [action] of traces[key]) {
    switch (action) {
      case "chooseRange":
        await ui.change(
          es ? "Inicio del rango AAAA-MM-DD" : "Range start YYYY-MM-DD",
          omit === "start" ? "" : startDate,
        );
        await ui.change(
          es
            ? "Fin exclusivo del rango AAAA-MM-DD"
            : "Exclusive range end YYYY-MM-DD",
          omit === "end" ? "" : omit === "order" ? startDate : "2030-04-01",
        );
        break;
      case "invalidRange":
        await ui.press(load);
        expect(ui.notice()).toEqual([
          es ? "Revisa el rango." : "Check the range.",
        ]);
        expect(get).not.toHaveBeenCalled();
        break;
      case "load":
        get.mockReturnValueOnce(list.promise);
        await ui.press(load);
        expect(get).toHaveBeenCalledExactlyOnceWith(base);
        expect(ui.button(load)?.disabled).toBe(true);
        break;
      case "failed":
        await act(async () => list.resolve(failure!));
        expect(ui.notice()).toEqual([
          es ? "No se pudo cargar la lista." : "Could not load the list.",
        ]);
        break;
      case "expired":
        await act(async () => list.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "none":
        await act(async () => list.resolve(empty()));
        expect(ui.contents()).toContain(
          es ? "No hay citas en el rango." : "No appointments in this range.",
        );
        break;
      case "first":
        await act(async () =>
          list.resolve(
            Response.json({
              items: [{ ...row, visibility: es ? "SHARED" : "PRIVATE" }],
              nextCursor: "next/page",
            }),
          ),
        );
        expect(ui.contents()).toContain("Especial · visit · Salud");
        expect(ui.button(more)?.disabled).toBe(false);
        if (shared) {
          expect(ui.child(CivilEdit)).toBeUndefined();
          expect(ui.child(SharedCivilDetail)?.appointmentId).toBe("visit");
        } else
          expect(ui.child(CivilVisibility)?.operation).toBe(
            es ? "privatize" : "share",
          );
        break;
      case "more": {
        const simple = {
          type: "DATE_ONLY",
          startDate,
          id: "x",
          title: "Seguimiento",
          version: 4,
          reason: "Revisión",
          place: "Clínica",
        };
        get.mockResolvedValueOnce(
          Response.json({
            items: [
              { ...simple, cancelledAt: "2030-01-01" },
              { ...simple, id: "y", completedAt: "2030-01-01" },
            ],
            nextCursor: null,
          }),
        );
        await ui.press(more);
        expect(get).toHaveBeenLastCalledWith(base + "/next%2Fpage");
        expect(
          ui.tags("Text").filter((p) => text(p.children).includes(startDate)),
        ).toHaveLength(3);
        expect(ui.contents()).toContain(es ? "Cancelada" : "Cancelled");
        expect(ui.contents()).toContain(es ? "Realizada" : "Completed");
        break;
      }
      case "lost":
        await act(async () => ui.child(SharedCivilDetail)!.onScopeLost());
        expect(
          ui.tags("Text").filter((p) => text(p.children).includes(startDate)),
        ).toHaveLength(0);
        expect(ui.notice()[0]).toContain(
          es ? "La cita o el acceso" : "The appointment or access",
        );
        break;
      case "changed": {
        const current = {
          edit: ui.child(CivilEdit),
          dates: ui.child(CivilDates),
          history: ui.child(HistoricalCorrection),
          cancel: ui.child(CivilCancellation),
          complete: ui.child(CivilCompletion),
          visibility: ui.child(CivilVisibility),
          delete: ui.child(CivilDeletion),
          restore: ui.child(CivilDeleted),
        };
        get.mockResolvedValueOnce(empty());
        await act(async () =>
          current[source as keyof typeof current]!.onChanged(),
        );
        expect(get).toHaveBeenCalledTimes(3);
        expect(get).toHaveBeenLastCalledWith(base);
        expect(
          ui.tags("Text").filter((p) => text(p.children).includes(startDate)),
        ).toHaveLength(0);
        break;
      }
      case "fill":
        expect(!!ui.child(RecurrencePreview)).toBe(!shared);
        if (!shared) {
          await ui.change(
            es ? "Agenda" : "Calendar",
            omit === "calendar" ? "" : calendarId,
          );
          await ui.press(es ? "Compartida" : "Shared");
        }
        await ui.change(
          es ? "Título" : "Title",
          omit === "title" ? " " : row.title,
        );
        await ui.change(
          es ? "Motivo" : "Reason",
          omit === "reason" ? "" : row.reason,
        );
        await ui.change(
          es ? "Lugar" : "Place",
          omit === "place" ? "" : row.place,
        );
        await ui.press(
          mode === "PHONE"
            ? es
              ? "Telefónica"
              : "Phone"
            : mode === "VIRTUAL"
              ? "Virtual"
              : mode === "CUSTOM"
                ? es
                  ? "Personalizada"
                  : "Custom"
                : es
                  ? "✓ Presencial"
                  : "✓ In person",
        );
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
            omit === "contact" ? " " : " " + link + " ",
          );
        if (mode === "IN_PERSON" && omit !== "address")
          await ui.change(es ? "Dirección" : "Address", "Calle 1");
        await ui.press(es ? "Urgente" : "Urgent");
        await ui.press(
          allDay
            ? es
              ? "Todo el día"
              : "All day"
            : es
              ? "✓ Solo fecha"
              : "✓ Date only",
        );
        await ui.change(
          es ? "Fecha inicial AAAA-MM-DD" : "Start date YYYY-MM-DD",
          omit === "start" ? "" : startDate,
        );
        if (allDay) {
          await ui.change(
            es
              ? "Fecha final exclusiva AAAA-MM-DD"
              : "Exclusive end date YYYY-MM-DD",
            omit === "end" ? "" : omit === "order" ? startDate : endDate,
          );
          const label = es ? "Ocupado" : "Busy";
          await ui.press("✓ " + label);
          await ui.press(label);
        }
        if (!shared)
          await act(async () =>
            ui.child(CreateCategorySelector)!.onChange([category]),
          );
        expect(write).not.toHaveBeenCalled();
        break;
      case "invalid":
        await ui.press(create);
        expect(ui.notice()[0]).toContain(
          es ? "Revisa los campos" : "Check the fields",
        );
        expect(write).not.toHaveBeenCalled();
        break;
      case "create":
        write.mockReturnValueOnce(submission.promise);
        await ui.press(create);
        expect(write).toHaveBeenCalledExactlyOnceWith(
          shared
            ? "/api/v1/appointments/delegated-civil/" + owner
            : "/api/v1/appointments/civil",
          {
            requestKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
            ...(shared
              ? {}
              : { calendarId, visibility: "SHARED", categoryIds: [category] }),
            title: row.title,
            reason: row.reason,
            place: row.place,
            modality: mode,
            priority: "URGENT",
            type: allDay ? "ALL_DAY" : "DATE_ONLY",
            startDate,
            ...(allDay ? { endDate, busy: true } : {}),
            ...(mode === "IN_PERSON" ? { address: "Calle 1" } : {}),
            ...(mode === "CUSTOM" ? { customModalityId: custom } : {}),
            meetingLink: mode === "VIRTUAL" && !omit ? link : null,
            phoneNumber: mode === "PHONE" && !omit ? "1234" : null,
          },
        );
        expect(ui.button(retry)?.disabled).toBe(true);
        break;
      case "unauthorized":
        await act(async () => submission.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "refuse":
        await act(async () => submission.resolve(failure!));
        expect(ui.notice()[0]).toContain(
          es ? "Revisa los datos" : "Check the details",
        );
        expect(ui.button(retry)).toBeUndefined();
        break;
      case "uncertain":
        await act(async () => submission.resolve(failure!));
        expect(ui.button(retry)?.disabled).toBe(false);
        expect(ui.notice()[0]).toContain(
          es ? "Resultado no confirmado" : "Result not confirmed",
        );
        break;
      case "saved":
      case "retry": {
        const receipt = Response.json(
          { id: "created" },
          { status: action === "saved" ? 201 : 200 },
        );
        if (action === "retry") {
          write.mockResolvedValueOnce(receipt);
          await ui.press(retry);
          expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
        } else await act(async () => submission.resolve(receipt));
        expect(ui.notice()).toEqual([
          es ? "Cita creada: created" : "Appointment created: created",
        ]);
        expect(ui.button(retry)).toBeUndefined();
        break;
      }
      default:
        throw Error(action);
    }
  }
}
for (const es of [true, false]) {
  const lang = es ? "es " : "en ";
  for (const source of [
    "edit",
    "dates",
    "history",
    "cancel",
    "complete",
    "visibility",
    "delete",
    "restore",
  ])
    it(lang + "refresh after " + source, () =>
      replay("Refreshed", { es, source }),
    );
  it(lang + "scope lost", () => replay("Lost", { es, shared: true }));
  for (const omit of ["start", "end", "order"])
    it(lang + "invalid range " + omit, () => replay("Incorrect", { es, omit }));
  for (const [i, failure] of [
    status(500),
    Response.json({ items: 1 }),
    Response.json({ items: [], nextCursor: 2 }),
  ].entries())
    it(lang + "load error " + i, () => replay("Failed", { es, failure }));
  for (const key of ["Empty", "Expired", "Denied"] as const)
    it(lang + key, () => replay(key, { es }));
  for (const shared of [true, false])
    for (const mode of ["IN_PERSON", "PHONE", "CUSTOM", "VIRTUAL"])
      it(lang + mode + " shared=" + shared, () =>
        replay("Saved", { es, shared, mode, allDay: !shared }),
      );
  for (const mode of ["PHONE", "VIRTUAL"])
    it(lang + mode + " no contact", () =>
      replay("Saved", { es, mode, omit: "contact" }),
    );
  for (const omit of [
    "calendar",
    "title",
    "reason",
    "place",
    "start",
    "end",
    "order",
    "address",
    "custom",
  ])
    it(lang + "invalid " + omit, () =>
      replay("Invalid", {
        es,
        omit,
        mode: omit === "custom" ? "CUSTOM" : "IN_PERSON",
      }),
    );
  for (const code of [400, 404, 409])
    it(lang + "refused " + code, () =>
      replay("Refused", { es, failure: status(code) }),
    );
  for (const [i, failure] of [
    status(503),
    Response.json({ id: null }),
  ].entries())
    it(lang + "retry " + i, () => replay("Resolved", { es, failure }));
}
