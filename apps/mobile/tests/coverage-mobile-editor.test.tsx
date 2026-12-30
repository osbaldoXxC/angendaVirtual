import { act, mount, text } from "./coverage-mobile-controls";
import { it, vi, expect } from "vitest";
import { randomUUID } from "expo-crypto";
import {
  AppointmentEditor,
  type EditableAppointment,
} from "../src/AppointmentEditor";
import { editorStrings } from "../src/editor-strings";
import { CreateCategorySelector } from "../src/CreateCategorySelector";
import { CustomModalitySelector } from "../src/CustomModalitySelector";
import traces from "../../../docs/operacion/evidencias/I02/T-030c/editor.json";
vi.mock("expo-crypto", () => ({
  randomUUID: vi.fn(() => globalThis.crypto.randomUUID()),
}));
const id = "11000000-0000-4000-8000-000000000001";
const calendarId = "22000000-0000-4000-8000-000000000002";
const assignee = "33000000-0000-4000-8000-000000000003";
const path = "/api/v1/appointments/";
const appointment: EditableAppointment = {
  id,
  calendarId,
  version: 3,
  cancelledAt: null,
  completedAt: null,
  completionRevision: 0,
  title: "Taller",
  reason: "Revisión",
  place: "Sala",
  modality: "VIRTUAL",
  address: null,
  meetingLink: "https://example.test/sala",
  visibility: "PRIVATE",
  priority: "NORMAL",
  startsAt: "2028-11-05T05:15:00.125Z",
  endsAt: "2028-11-05T06:30:00Z",
  timeZone: "America/New_York",
};

const impactToken = "c".repeat(64);
const preview = {
  version: 3,
  impactToken,
  assignments: [{ id, assigneeId: assignee, completed: true }],
};
const badPreviews = [
  { version: 2 },
  { impactToken: "stale" },
  { assignments: null },
  ...[{ id: "x" }, { assigneeId: null }, { completed: 0 }].map((change) => ({
    assignments: [{ ...preview.assignments[0], ...change }],
  })),
];
type Mode = Parameters<typeof AppointmentEditor>[0]["mode"];

type Variant = {
  omit?: string;
  modality?: string;
  failure?: Response | null;
  empty?: boolean;
};
const status = (status: number) => new Response(null, { status });
async function replay(
  key: keyof typeof traces,
  mode: Mode,
  es: boolean,
  { omit, modality = "VIRTUAL", failure, empty }: Variant = {},
) {
  const locale = es ? "es-MX" : "en-US",
    t = editorStrings[locale];
  const read = vi.fn(),
    write = vi.fn(),
    onChanged = vi.fn(),
    onClose = vi.fn(),
    onUnauthorized = vi.fn();
  const session = { read, write } as Parameters<
    typeof AppointmentEditor
  >[0]["session"];
  const ui = await mount(() =>
    AppointmentEditor({
      session,
      locale,
      mode,
      appointment: mode === "create" ? null : appointment,
      calendarId,
      onUnauthorized,
      onClose,
      onChanged,
    }),
  );
  const submit =
    mode === "delete"
      ? t.confirmDelete
      : mode === "cancel"
        ? t.confirmCancel
        : mode === "complete"
          ? t.confirmComplete
          : t.save;
  const restore = Promise.withResolvers<Response>();
  const waiting = Promise.withResolvers<Response | null>(),
    loading = Promise.withResolvers<Response | null>();
  const ok = () => Response.json({ id, version: 4, completionRevision: 1 });
  const settle = async (response: Response | null) =>
    act(async () => waiting.resolve(response));
  const success = () => {
    expect(onChanged).toHaveBeenCalledOnce();
    expect(ui.notice()).toEqual([t.success]);
    expect(ui.button(t.retry)).toBeUndefined();
    if (mode === "create") expect(ui.contents()).toContain(id);
  };
  for (const [action] of traces[key]) {
    switch (action) {
      case "fill":
        if (mode === "create" || mode === "edit") {
          if (mode === "create") {
            await ui.change(t.calendarId, calendarId);
            await act(async () =>
              ui.child(CreateCategorySelector)!.onChange([assignee]),
            );
          } else if (omit !== "impact") {
            const impact = ui
              .buttons()
              .find((b) =>
                text(b.children).startsWith(es ? "Acepto que" : "I understand"),
              )!;
            await act(async () => impact.onPress!());
            expect(ui.button(t.shared)?.disabled).toBe(true);
            if (omit !== "end") await ui.press(t.removeEnd);
          }
          for (const [name, label, value] of [
            ["title", t.title, "Cita"],
            ["reason", t.reason, "Control"],
            ["place", t.place, "Sala"],
            ["zone", t.zone, "UTC"],
            ["start", t.start, appointment.startsAt],
          ])
            await ui.change(label, omit === name ? " " : value);
          await ui.press(
            modality === "PHONE"
              ? t.phone
              : modality === "VIRTUAL"
                ? t.virtual
                : modality === "CUSTOM"
                  ? es
                    ? "Personalizada"
                    : "Custom"
                  : t.inPerson,
          );
          if (modality === "VIRTUAL")
            await ui.change(
              es ? "Enlace de reunión" : "Meeting link",
              " https://example.test/new ",
            );
          if (modality === "PHONE")
            await ui.change(es ? "Teléfono" : "Phone number", " 1234 ");
          if (modality === "IN_PERSON" && omit !== "address")
            await ui.change(t.address, "Centro");
          if (modality === "CUSTOM" && omit !== "custom")
            await act(async () =>
              ui.child(CustomModalitySelector)!.onChange(assignee),
            );
          await ui.press(t.urgent);
        }
        expect(write).not.toHaveBeenCalled();
        break;
      case "reject":
      case "noKey":
        if (action === "noKey")
          vi.mocked(randomUUID).mockImplementationOnce(() => {
            throw Error("unavailable");
          });
        await ui.press(submit);
        expect(ui.notice()).toEqual([
          action === "reject" ? t.invalid : t.unavailableKey,
        ]);
        expect(write).not.toHaveBeenCalled();
        break;
      case "inspect":
        expect(ui.button(submit)?.disabled).toBe(true);
        read.mockReturnValueOnce(loading.promise);
        await ui.press(
          es ? "Consultar responsables afectados" : "Review affected assignees",
        );
        expect(read).toHaveBeenCalledExactlyOnceWith(
          path + id + "/deletion-preview",
        );
        break;
      case "stale":
      case "lost":
        await act(async () => loading.resolve(failure!));
        if (action === "lost") expect(onUnauthorized).toHaveBeenCalledOnce();
        else
          expect(ui.notice()[0]).toContain(
            es ? "No se pudo consultar" : "Could not review",
          );
        expect(ui.button(submit)?.disabled).toBe(true);
        expect(write).not.toHaveBeenCalled();
        break;
      case "current":
        await act(async () =>
          loading.resolve(
            Response.json(empty ? { ...preview, assignments: [] } : preview),
          ),
        );
        expect(ui.contents()).toContain(
          empty
            ? es
              ? "Sin responsables activos"
              : "No active assignees"
            : assignee,
        );
        expect(ui.button(submit)?.disabled).toBe(false);
        break;
      case "submit":
      case "remove": {
        write.mockReturnValueOnce(waiting.promise);
        await ui.press(submit);
        const fields = {
          title: "Cita",
          reason: "Control",
          place: "Sala",
          priority: "URGENT",
          modality,
          visibility: "PRIVATE",
          timeZone: "UTC",
          startsAt: appointment.startsAt,
          meetingLink:
            modality === "VIRTUAL" ? "https://example.test/new" : null,
          phoneNumber: modality === "PHONE" ? "1234" : null,
          ...(modality === "IN_PERSON" ? { address: "Centro" } : {}),
          ...(modality === "CUSTOM" ? { customModalityId: assignee } : {}),
        };
        expect(write).toHaveBeenCalledExactlyOnceWith(
          mode === "create" ? path : path + id + "/" + mode,
          {
            requestKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
            ...(mode === "create"
              ? { calendarId, categoryIds: [assignee], ...fields }
              : mode === "edit"
                ? { baseVersion: 3, discardReminders: true, ...fields }
                : {
                    baseVersion: 3,
                    confirmed: true,
                    ...(mode === "delete" ? { impactToken } : {}),
                  }),
          },
        );
        expect(ui.button(t.back)?.disabled).toBe(true);
        expect(ui.contents()).toContain(t.locked);
        expect(onChanged).not.toHaveBeenCalled();
        break;
      }
      case "expired":
        await settle(failure!);
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "refused":
        await settle(failure!);
        expect(ui.notice()).toEqual([
          failure!.status === 400
            ? t.invalid
            : failure!.status === 404 && mode === "create"
              ? t.categoryUnavailable
              : t.conflict,
        ]);
        expect(ui.button(submit)?.disabled).toBe(false);
        expect(ui.button(t.retry)).toBeUndefined();
        break;
      case "overlap":
        await settle(
          Response.json(
            {
              code: "OVERLAP_CONFIRMATION_REQUIRED",
              confirmationToken: "synthetic",
            },
            { status: 409 },
          ),
        );
        expect(ui.notice()).toEqual([t.overlap]);
        expect(write).toHaveBeenCalledOnce();
        expect(onChanged).not.toHaveBeenCalled();
        break;
      case "uncertain":
      case "retryDelete":
        await settle(failure!);
        expect(ui.notice()).toEqual([
          failure!.status !== 503
            ? t.uncertain
            : mode === "complete"
              ? t.completeUnavailable
              : mode === "delete"
                ? t.transitionUnavailable
                : t.unavailable,
        ]);
        expect(onChanged).not.toHaveBeenCalled();
        expect(ui.button(t.back)?.disabled).toBe(true);
        break;
      case "confirm":
      case "retry":
      case "repeat":
        write.mockResolvedValueOnce(ok());
        await ui.press(action === "confirm" ? t.confirmOverlap : t.retry);
        expect(write.mock.calls[1]).toEqual([
          write.mock.calls[0][0],
          {
            ...write.mock.calls[0][1],
            ...(action === "confirm"
              ? { overlapConfirmation: "synthetic" }
              : {}),
          },
        ]);
        success();
        break;
      case "deleted":
      case "ack":
        await settle(ok());
        success();
        if (action === "ack") {
          await ui.press(t.close);
          expect(onClose).toHaveBeenCalledOnce();
        }
        break;
      case "restore":
        await ui.press(t.restore);
        expect(ui.contents()).toContain(t.restoreWarning);
        expect(write).toHaveBeenCalledOnce();
        break;
      case "back":
        await ui.press(t.back);
        expect(ui.button(t.confirmRestore)).toBeUndefined();
        expect(ui.button(t.restore)).toBeDefined();
        expect(write).toHaveBeenCalledOnce();
        break;
      case "accept":
        write.mockReturnValueOnce(restore.promise);
        await ui.press(t.confirmRestore);
        expect(write).toHaveBeenLastCalledWith(path + id + "/restore", {
          baseVersion: 4,
          confirmed: true,
          requestKey: expect.any(String),
        });
        expect(write.mock.calls[1][1].requestKey).not.toBe(
          write.mock.calls[0][1].requestKey,
        );
        break;
      case "restored":
        await act(async () => restore.resolve(Response.json({ version: 5 })));
        expect(onChanged).toHaveBeenCalledTimes(2);
        expect(ui.notice()).toEqual([t.success]);
        expect(ui.button(t.restore)).toBeUndefined();
        break;
      default:
        throw Error(action);
    }
  }
  if (
    ["Invalid", "Expired", "KeyError", "Stale", "Denied", "Refused"].includes(
      key,
    )
  )
    expect(onChanged).not.toHaveBeenCalled();
}

for (const es of [true, false]) {
  const lang = es ? "es " : "en ";
  for (const mode of ["create", "edit", "cancel", "complete"] as const) {
    const name = lang + mode + " ";
    for (const modality of mode === "create" || mode === "edit"
      ? ["VIRTUAL", "PHONE", "IN_PERSON", "CUSTOM"]
      : ["VIRTUAL"])
      it(name + "saved " + modality, () =>
        replay("Saved", mode, es, { modality }),
      );
    for (const code of [400, 404, 409, 412])
      it(name + "refused " + code, () =>
        replay("Refused", mode, es, { failure: status(code) }),
      );
    for (const code of [500, 503])
      it(name + "retry " + code, () =>
        replay("Resolved", mode, es, { failure: status(code) }),
      );
    it(name + "expired", () =>
      replay("Expired", mode, es, { failure: es ? null : status(401) }),
    );
    it(name + "key unavailable", () => replay("KeyError", mode, es));
    if (mode === "edit" || mode === "create") {
      it(name + "confirm", () => replay("Confirmed", mode, es));
      for (const omit of [
        "title",
        "reason",
        "place",
        "zone",
        "start",
        "custom",
        "address",
        ...(mode === "edit" ? ["impact", "end"] : []),
      ])
        it(name + "invalid " + omit, () =>
          replay("Invalid", mode, es, {
            omit,
            modality:
              omit === "custom"
                ? "CUSTOM"
                : omit === "address"
                  ? "IN_PERSON"
                  : "PHONE",
          }),
        );
    }
  }
  for (const [i, failure] of [
    status(500),
    ...badPreviews.map((change) => Response.json({ ...preview, ...change })),
  ].entries())
    it(lang + "invalid preview " + i, () =>
      replay("Stale", "delete", es, { failure }),
    );
  it(lang + "denied", () =>
    replay("Denied", "delete", es, { failure: es ? null : status(401) }),
  );
  it(lang + "cancel restore", () =>
    replay("Cancelled", "delete", es, { empty: true }),
  );
  it(lang + "restore", () => replay("Restored", "delete", es));
  for (const [i, failure] of [
    status(503),
    Response.json({ version: 3 }),
    Response.json({ version: 4.5 }),
  ].entries())
    it(lang + "delete retry " + i, () =>
      replay("Removed", "delete", es, { failure }),
    );
  for (const [i, receipt] of [
    { version: 4, completionRevision: 0 },
    { version: 4, completionRevision: null },
    { version: null, completionRevision: 1 },
  ].entries())
    it(lang + "bad completion " + i, () =>
      replay("Resolved", "complete", es, { failure: Response.json(receipt) }),
    );
  it(lang + "bad creation", () =>
    replay("Resolved", "create", es, { failure: Response.json({ id: "bad" }) }),
  );
}
