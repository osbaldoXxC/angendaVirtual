import { act, mount } from "./coverage-mobile-controls";

import { it, expect, vi } from "vitest";

import { CivilDates } from "../src/CivilDates";
import { CivilEdit } from "../src/CivilEdit";
import { CustomModalitySelector } from "../src/CustomModalitySelector";
import { CreateCategorySelector } from "../src/CreateCategorySelector";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/civil.json";

const get = vi.fn(),
  write = vi.fn();
const id = "11111111-1111-4111-8111-111111111111";
const custom = "22222222-2222-4222-8222-222222222222";
const category = "33333333-3333-4333-8333-333333333333";
const record = {
  version: 2,
  title: "Cita",
  reason: "Control",
  place: "Clínica",
  modality: "PHONE",
  priority: "NORMAL",
  address: null,
  meetingLink: null,
  phoneNumber: "1234",
  customModalityId: null,
  categoryIds: [category],
};
const base = "/api/v1/appointments/civil/" + id;
const status = (code: number) => new Response(null, { status: code });
const ok = () => Response.json({ version: 3 });
type Variant = {
  es?: boolean;
  failure?: Response;
  mode?: string;
  omit?: string;
  allDay?: boolean;
};
async function replay(
  key: keyof typeof traces,
  dates: boolean,
  {
    es = false,
    failure,
    mode = "VIRTUAL",
    omit = "",
    allDay = true,
  }: Variant = {},
) {
  const onUnauthorized = vi.fn(),
    onPendingChange = vi.fn(),
    onChanged = vi.fn();
  const shared = {
    session: { read: get, write } as Parameters<
      typeof CivilDates
    >[0]["session"],
    locale: es ? ("es-MX" as const) : ("en-US" as const),
    onUnauthorized,
    onPendingChange,
    onChanged,
  };
  const ui = await mount(() =>
    dates
      ? CivilDates({
          ...shared,
          appointment: {
            id,
            version: 2,
            startDate: "2030-01-02",
            ...(allDay
              ? { type: "DATE_ONLY" }
              : { type: "ALL_DAY", endDate: "2030-01-03", busy: false }),
          },
        })
      : CivilEdit({ ...shared, appointmentId: id }),
  );
  const open = dates
    ? es
      ? "Cambiar fechas"
      : "Change dates"
    : es
      ? "Editar datos"
      : "Edit details";
  const confirm = es ? "Confirmar cambio" : "Confirm change";
  const retry = es ? "Reintentar la misma solicitud" : "Retry the same request";
  const list = Promise.withResolvers<Response>(),
    submission = Promise.withResolvers<Response>();
  const customLink = "https://example.test/cita";
  for (const [action] of traces[key]) {
    switch (action) {
      case "open":
        if (!dates) get.mockReturnValueOnce(list.promise);
        await ui.press(open);
        if (dates)
          expect(ui.field(es ? "Inicio" : "Start").value).toBe("2030-01-02");
        else expect(get).toHaveBeenCalledExactlyOnceWith(base);
        break;
      case "expired":
        await act(async () => list.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "bad":
        await act(async () => list.resolve(failure!));
        expect(ui.notice()[0]).toContain(
          es ? "No se pudo cargar" : "Could not load",
        );
        expect(ui.button(confirm)).toBeUndefined();
        break;
      case "edit":
        if (dates) {
          await ui.press(
            allDay
              ? es
                ? "Todo el día"
                : "All day"
              : es
                ? "Solo fecha"
                : "Date only",
          );
          await ui.change(
            es ? "Inicio" : "Start",
            omit === "start" ? "" : "2030-02-01",
          );
          if (allDay) {
            await ui.change(
              es ? "Final exclusivo" : "Exclusive end",
              omit === "end"
                ? ""
                : omit === "order"
                  ? "2030-02-01"
                  : "2030-02-03",
            );
            const label = es ? "Ocupado" : "Busy";
            await ui.press("✓ " + label);
            await ui.press(label);
          }
        } else {
          await act(async () => list.resolve(Response.json(record)));
          expect(ui.field(es ? "Teléfono" : "Phone number").value).toBe("1234");
          await ui.change(
            es ? "Título" : "Title",
            omit === "title" ? " " : "Revisión",
          );
          await ui.change(
            es ? "Motivo" : "Reason",
            omit === "reason" ? " " : "Seguimiento",
          );
          await ui.change(
            es ? "Lugar" : "Place",
            omit === "place" ? " " : "Consultorio",
          );
          await ui.press(
            mode === "PHONE"
              ? es
                ? "✓ Telefónica"
                : "✓ Phone"
              : mode === "VIRTUAL"
                ? "Virtual"
                : mode === "CUSTOM"
                  ? es
                    ? "Personalizada"
                    : "Custom"
                  : es
                    ? "Presencial"
                    : "In person",
          );
          if (mode === "IN_PERSON" && omit !== "address")
            await ui.change(es ? "Dirección" : "Address", "Calle 1");
          if (mode === "CUSTOM" && omit !== "custom")
            await act(async () =>
              ui.child(CustomModalitySelector)!.onChange(custom),
            );
          if (mode === "VIRTUAL")
            await ui.change(
              es ? "Enlace de reunión" : "Meeting link",
              omit === "contact" ? " " : " " + customLink + " ",
            );
          if (mode === "PHONE")
            await ui.change(
              es ? "Teléfono" : "Phone number",
              omit === "contact" ? " " : " 5678 ",
            );
          await ui.press(es ? "Alta" : "High");
          expect(ui.child(CreateCategorySelector)?.preserveSelection).toBe(
            true,
          );
        }
        expect(write).not.toHaveBeenCalled();
        break;
      case "invalid":
        await ui.press(confirm);
        expect(ui.notice()).toEqual([
          dates
            ? es
              ? "Revisa las fechas."
              : "Check the dates."
            : es
              ? "Revisa los datos."
              : "Check the details.",
        ]);
        break;
      case "submit":
        write.mockReturnValueOnce(submission.promise);
        await ui.press(confirm);
        expect(write).toHaveBeenCalledExactlyOnceWith(
          base + (dates ? "/dates" : "/edit"),
          {
            baseVersion: 2,
            confirmed: true,
            requestKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
            ...(dates
              ? {
                  type: allDay ? "ALL_DAY" : "DATE_ONLY",
                  startDate: "2030-02-01",
                  ...(allDay ? { endDate: "2030-02-03", busy: true } : {}),
                }
              : {
                  title: "Revisión",
                  reason: "Seguimiento",
                  place: "Consultorio",
                  priority: "HIGH",
                  categoryIds: [category],
                  modality: mode,
                  ...(mode === "CUSTOM" ? { customModalityId: custom } : {}),
                  ...(mode === "IN_PERSON" ? { address: "Calle 1" } : {}),
                  phoneNumber: mode === "PHONE" && !omit ? "5678" : null,
                  meetingLink: mode === "VIRTUAL" && !omit ? customLink : null,
                }),
          },
        );
        expect(onPendingChange).toHaveBeenCalledExactlyOnceWith(true);
        expect(ui.button(open)?.disabled).toBe(true);
        break;
      case "unauthorized":
        await act(async () => submission.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "rejected":
        await act(async () => submission.resolve(failure!));
        expect(ui.notice()[0]).toContain(
          es ? "La cita cambió" : "The appointment changed",
        );
        expect(ui.button(confirm)).toBeUndefined();
        expect(onPendingChange).toHaveBeenLastCalledWith(false);
        break;
      case "uncertain":
        await act(async () => submission.resolve(failure!));
        expect(ui.button(retry)?.disabled).toBe(false);
        expect(ui.notice()[0].toLowerCase()).toContain(
          es ? "reintenta" : "retry",
        );
        expect(onChanged).not.toHaveBeenCalled();
        expect(onPendingChange).toHaveBeenCalledTimes(1);
        break;
      case "retry":
      case "saved":
        if (action === "retry") {
          write.mockResolvedValueOnce(ok());
          await ui.press(retry);
          expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
        } else await act(async () => submission.resolve(ok()));
        expect(onChanged).toHaveBeenCalledOnce();
        expect(onPendingChange).toHaveBeenLastCalledWith(false);
        expect(ui.button(open)?.disabled).toBe(false);
        expect(ui.button(confirm)).toBeUndefined();
        if (!dates)
          expect(ui.notice()).toEqual([
            es ? "Cambio guardado." : "Change saved.",
          ]);
        break;
      default:
        throw Error(action);
    }
  }
  if (["Invalid", "Failed", "Expired"].includes(key))
    expect(write).not.toHaveBeenCalled();
  if (!["Saved", "Resolved"].includes(key))
    expect(onChanged).not.toHaveBeenCalled();
}
it("expired before loading", () => replay("Expired", false));
for (const [i, invalid] of [
  { version: 1.5 },
  { categoryIds: [2] },
  ...Object.keys(record)
    .filter((k) => k !== "version")
    .map((k) => ({ [k]: 1 })),
].entries())
  it("bad appointment " + i, () =>
    replay("Failed", false, {
      failure: Response.json({ ...record, ...invalid }),
    }),
  );
for (const es of [true, false]) {
  const lang = es ? "es " : "en ";
  it(lang + "load failure", () =>
    replay("Failed", false, { es, failure: status(500) }),
  );
  for (const mode of ["CUSTOM", "PHONE", "VIRTUAL", "IN_PERSON"])
    it(lang + mode, () => replay("Saved", false, { es, mode }));
  for (const mode of ["PHONE", "VIRTUAL"])
    it(lang + "clear " + mode, () =>
      replay("Saved", false, { es, mode, omit: "contact" }),
    );
  for (const omit of ["place", "reason", "title", "address", "custom"])
    it(lang + "missing " + omit, () =>
      replay("Invalid", false, {
        es,
        omit,
        mode: omit === "custom" ? "CUSTOM" : "IN_PERSON",
      }),
    );
  for (const allDay of [true, false])
    it(lang + "all day " + allDay, () => replay("Saved", true, { es, allDay }));
  for (const omit of ["start", "end", "order"])
    it(lang + "invalid dates " + omit, () =>
      replay("Invalid", true, { es, omit }),
    );
  for (const dates of [true, false]) {
    const name = lang + (dates ? "dates " : "details ");
    it(name + "expired", () => replay("Denied", dates, { es }));
    for (const code of [400, 404, 409, 412])
      it(name + code, () =>
        replay("Refused", dates, { es, failure: status(code) }),
      );
    for (const [i, failure] of [
      status(503),
      Response.json({ version: 2 }),
      Response.json({ version: 2.5 }),
    ].entries())
      it(name + "retry " + i, () => replay("Resolved", dates, { es, failure }));
  }
}
