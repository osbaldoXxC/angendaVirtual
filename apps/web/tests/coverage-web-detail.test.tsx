import { act } from "react";
import { it, expect, vi } from "vitest";
import { mount } from "./coverage-web-controls";
import { CivilCalendarDetail } from "../src/CivilCalendarDetail";
import { CivilCancellation } from "../src/CivilCancellation";
import { CivilCompletion } from "../src/CivilCompletion";
import { CivilDeletion } from "../src/CivilDeletion";
import { CivilVisibility } from "../src/CivilVisibility";
import { CivilEdit } from "../src/CivilEdit";
import { CivilDates } from "../src/CivilDates";
import { AppointmentRevisions } from "../src/AppointmentRevisions";
import { AppointmentDetailDialog } from "../src/AppointmentDetailDialog";
import { getWithSession } from "../src/http";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/detail.json";
vi.mock("../src/http", () => ({ getWithSession: vi.fn() }));
const get = vi.mocked(getWithSession);
const id = "11111111-1111-4111-8111-111111111111";
const recurrence = {
  seriesId: "22222222-2222-4222-8222-222222222222",
  ordinal: 2,
  nominalDate: "2026-12-20",
  sourceRevision: 1,
};
const record = {
  id,
  title: "Cita inicial",
  reason: "Revisión",
  place: "Hospital",
  address: "Calle 1",
  modality: "OTHER",
  customModalityName: "Visita",
  meetingLink: null,
  phoneNumber: null,
  priority: "NORMAL",
  type: "ALL_DAY",
  startDate: "2026-12-21",
  endDate: "2026-12-22",
  busy: true,
  visibility: "PRIVATE",
  cancelledAt: null,
  completedAt: null,
  version: 2,
  recurrence,
};
const actions = {
  edit: CivilEdit,
  dates: CivilDates,
  cancel: CivilCancellation,
  complete: CivilCompletion,
  visibility: CivilVisibility,
  delete: CivilDeletion,
};
type Child = { onPendingChange?(value: boolean): void; onChanged(): void };
type Action = keyof typeof actions;
async function replay(
  key: keyof typeof traces,
  es: boolean,
  action: Action = "edit",
  failure?: Response,
  completed = false,
) {
  const onUnauthorized = vi.fn(),
    onClose = vi.fn(),
    onPendingChange = vi.fn(),
    onChanged = vi.fn();
  const first = Promise.withResolvers<Response>(),
    next = Promise.withResolvers<Response>();
  get.mockReturnValueOnce(first.promise);
  const ui = await mount(() =>
    CivilCalendarDetail({
      locale: es ? "es-MX" : "en-US",
      appointmentId: id,
      onUnauthorized,
      onClose,
      onPendingChange,
      onChanged,
    }),
  );
  const dialog = () => ui.child(AppointmentDetailDialog);
  function child(name: Action): Child | undefined {
    switch (name) {
      case "edit":
        return ui.child(actions.edit);
      case "dates":
        return ui.child(actions.dates);
      case "cancel":
        return ui.child(actions.cancel);
      case "complete":
        return ui.child(actions.complete);
      case "visibility":
        return ui.child(actions.visibility);
      case "delete":
        return ui.child(actions.delete);
    }
  }
  const visible = () => Object.keys(actions).filter((k) => child(k as Action));
  const url = "/api/v1/appointments/civil/" + id;
  for (const [step] of traces[key]) {
    switch (step) {
      case "mountDetail":
        expect(get).toHaveBeenCalledExactlyOnceWith(url);
        expect(ui.notice()).toEqual([es ? "Cargando…" : "Loading…"]);
        expect(visible()).toEqual([]);
        break;
      case "expired":
        await act(async () =>
          first.resolve(new Response(null, { status: 401 })),
        );
        expect(onUnauthorized).toHaveBeenCalledOnce();
        expect(visible()).toEqual([]);
        break;
      case "bad":
      case "unavailable":
        await act(async () =>
          (step === "bad" ? first : next).resolve(failure!),
        );
        expect(ui.notice()).toEqual([
          es
            ? "La cita no está disponible."
            : "The appointment is unavailable.",
        ]);
        expect(ui.contents()).not.toContain(record.title);
        expect(visible()).toEqual([]);
        expect(ui.child(AppointmentRevisions)).toBeUndefined();
        break;
      case "closedRecord":
        await act(async () =>
          first.resolve(
            Response.json({
              ...record,
              [completed ? "completedAt" : "cancelledAt"]:
                "2026-12-20T10:00:00Z",
            }),
          ),
        );
        expect(visible()).toEqual([]);
        expect(ui.child(AppointmentRevisions)?.appointmentId).toBe(id);
        expect(ui.contents()).toContain(
          completed
            ? es
              ? "Realizada"
              : "Completed"
            : es
              ? "Cancelada"
              : "Cancelled",
        );
        break;
      case "current":
        await act(async () => first.resolve(Response.json(record)));
        expect(ui.contents()).toContain(record.title);
        expect(ui.contents()).toContain(es ? "Número: 3" : "Number: 3");
        expect(visible()).toEqual(Object.keys(actions));
        expect(ui.child(CivilVisibility)?.operation).toBe("share");
        break;
      case "begin":
        await act(async () => child(action)!.onPendingChange!(true));
        expect(onPendingChange).toHaveBeenCalledExactlyOnceWith(true);
        expect(visible()).toEqual([action]);
        expect(dialog()?.closeDisabled).toBe(true);
        break;
      case "release":
        await act(async () => child(action)!.onPendingChange!(false));
        expect(onPendingChange).toHaveBeenLastCalledWith(false);
        expect(dialog()?.closeDisabled).toBe(false);
        break;
      case "reload":
        get.mockReturnValueOnce(next.promise);
        await act(async () => child(action)!.onChanged());
        expect(onChanged).toHaveBeenCalledOnce();
        expect(get.mock.calls).toEqual([[url], [url]]);
        expect(ui.contents()).not.toContain(record.title);
        expect(visible()).toEqual([]);
        break;
      case "updated": {
        const change = {
          edit: {
            title: "Videollamada",
            modality: "VIDEO",
            customModalityName: null,
            meetingLink: "https://example.test/room",
            address: null,
          },
          dates: { startDate: "2026-12-22", endDate: "2026-12-23" },
          cancel: { cancelledAt: "2026-12-20T10:00:00Z" },
          complete: { completedAt: "2026-12-20T10:00:00Z", version: 2 },
          visibility: { visibility: "SHARED" },
          delete: {},
        }[action];
        await act(async () =>
          next.resolve(Response.json({ ...record, version: 3, ...change })),
        );
        if (action === "cancel" || action === "complete")
          expect(visible()).toEqual([]);
        else expect(ui.child(CivilVisibility)?.version).toBe(3);
        if (action === "visibility")
          expect(ui.child(CivilVisibility)?.operation).toBe("privatize");
        if (action === "edit")
          expect(ui.contents()).toContain("https://example.test/room");
        if (action === "dates") expect(ui.contents()).toContain("2026-12-23");
        break;
      }
      default:
        throw Error(step);
    }
  }
  expect(dialog()?.closeDisabled).toBe(false);
  await act(async () => dialog()!.onClose());
  expect(onClose).toHaveBeenCalledOnce();
}
for (const es of [true, false]) {
  const lang = es ? "es " : "en ";
  it(lang + "expired", () => replay("Expired", es));
  it(lang + "deleted", () =>
    replay("Lost", es, "delete", new Response(null, { status: 404 })),
  );
  for (const action of [
    "edit",
    "dates",
    "cancel",
    "complete",
    "visibility",
  ] as const)
    it(lang + "reload " + action, () => replay("Fresh", es, action));
  for (const completed of [true, false])
    it(lang + "closed completed=" + completed, () =>
      replay("Readonly", es, "edit", undefined, completed),
    );
}
for (const [i, invalid] of [
  { id: "another" },
  ...[
    "title",
    "reason",
    "place",
    "modality",
    "priority",
    "address",
    "customModalityName",
    "meetingLink",
    "phoneNumber",
    "type",
    "startDate",
    "endDate",
    "busy",
    "visibility",
    "cancelledAt",
    "completedAt",
  ].map((k) => ({ [k]: 3 })),
  { version: 1.5 },
  ...[
    { seriesId: 1 },
    { ordinal: -1 },
    { ordinal: 1.5 },
    { nominalDate: 1 },
    { nominalDate: "bad" },
    { sourceRevision: 0 },
    { sourceRevision: 0.1 },
  ].map((v) => ({ recurrence: { ...recurrence, ...v } })),
].entries()) {
  it("invalid appointment " + i, () =>
    replay("Error", false, "edit", Response.json({ ...record, ...invalid })),
  );
}
