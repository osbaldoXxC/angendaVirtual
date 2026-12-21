import React, {
  act,
  createElement,
  isValidElement,
  useState,
  type ReactNode,
  type ReactElement,
} from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import {
  AppointmentEditor,
  type EditableAppointment,
} from "../src/AppointmentEditor";
import { CreateCategorySelector } from "../src/CreateCategorySelector";
import { CustomModalitySelector } from "../src/CustomModalitySelector";
import { editorMessages } from "../src/editor-messages";
import { getWithSession, post } from "../src/http";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/editor.json";
import catalogs from "../../../docs/operacion/evidencias/I02/T-030b/catalog.json";
vi.mock("../src/http", () => ({ getWithSession: vi.fn(), post: vi.fn() }));
const get = vi.mocked(getWithSession),
  send = vi.mocked(post);
type Control = {
  children?: ReactNode;
  disabled?: boolean;
  checked?: boolean;
  value?: string;
  role?: string;
  onChange?: (event: { target: { value: string; checked: boolean } }) => void;
  onClick?: () => void;
  onSubmit?: (e: { preventDefault: () => void }) => void;
};
function nodes(tree: ReactNode): ReactElement<Control>[] {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!isValidElement<Control>(tree)) return [];
  // Datalist options have no handlers and contain the whole timezone database.
  return tree.type === "datalist" ? [] : [tree, ...nodes(tree.props.children)];
}
function text(tree: ReactNode): string {
  if (Array.isArray(tree)) return tree.map(text).join("");
  if (isValidElement<Control>(tree)) return text(tree.props.children);
  return typeof tree === "string" || typeof tree === "number"
    ? String(tree)
    : "";
}
let root: ReturnType<typeof createRoot> | undefined;
afterEach(async () => {
  await act(async () => {
    root?.unmount();
  });
  root = undefined;
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
// Run hooks with React while keeping host layout and nested controls out of the probe.
async function mount(render: () => ReactNode) {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const doc = Object.assign(new EventTarget(), { activeElement: null });
  vi.stubGlobal(
    "window",
    Object.assign(new EventTarget(), {
      document: doc,
      HTMLIFrameElement: class {},
    }),
  );
  vi.stubGlobal("document", doc);
  root = createRoot({
    nodeType: 1,
    tagName: "DIV",
    ownerDocument: doc,
    addEventListener() {},
  } as unknown as Element);
  let tree: ReactNode;
  function Probe() {
    tree = render();
    return null;
  }
  await act(async () => {
    root!.render(createElement(Probe));
  });
  const tags = (name: string) =>
    nodes(tree)
      .filter((n) => n.type === name)
      .map((n) => n.props);
  const button = (label: string) =>
    tags("button").find((n) => text(n.children) === label);
  const field = (label: string) => {
    const row = tags("label").find((n) =>
      text(n.children).trim().startsWith(label),
    );
    const control = nodes(row?.children).find(
      (n) => n.type === "input" || n.type === "select",
    );
    if (!control) throw Error("Missing field " + label);
    return control.props;
  };
  return {
    field,
    button,
    tags,
    contents: () => text(tree),
    change: async (label: string, value: string) =>
      act(async () =>
        field(label).onChange!({ target: { value, checked: true } }),
      ),
    press: async (label: string) => {
      const control = button(label);
      expect(control, label).toBeDefined();
      expect(control!.disabled).not.toBe(true);
      await act(async () => control!.onClick!());
    },
    submit: async () =>
      act(async () => tags("form")[0].onSubmit!({ preventDefault: vi.fn() })),
    notice: () =>
      tags("p")
        .filter((p) => p.role === "alert" || p.role === "status")
        .map((p) => text(p.children)),
  };
}
const id = "11000000-0000-4000-8000-000000000001";
const calendarId = "22000000-0000-4000-8000-000000000002";
const assignee = "33000000-0000-4000-8000-000000000003";
const path = "/api/v1/appointments/";
const appointment: EditableAppointment = {
  id,
  calendarId,
  version: 3,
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
const t = editorMessages["en-US"];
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
type Example = {
  mode: Mode;
  status?: number;
  invalid?: string;
  change?: object;
  modality?: string;
  receipt?: object;
};
const cases: Record<keyof typeof traces, Example[]> = {
  Invalid: [
    ...[
      "Title",
      "Reason",
      "Place",
      "IANA time zone",
      "Start with UTC offset",
      "Address",
      "CUSTOM",
      "offset",
      "end",
      "range",
      "zone",
    ].map((invalid) => ({ mode: "create" as const, invalid })),
    { mode: "edit", invalid: "impact" },
    { mode: "edit", invalid: "missingEnd" },
  ],
  Refusal: [400, 401, 404, 409, 412].map((status) => ({
    mode: "create",
    status,
  })),
  Uncertain: [
    { mode: "create", receipt: { id: "bad" } },
    { mode: "edit", receipt: { version: 3 } },
    { mode: "complete", receipt: { version: 4, completionRevision: 1 } },
    { mode: "complete", receipt: { version: 3, completionRevision: 0 } },
    { mode: "cancel", receipt: { version: 5 } },
    ...(["create", "edit", "cancel", "complete"] as const).map((mode) => ({
      mode,
      status: 503,
    })),
  ],
  Overlap: [
    { mode: "create", modality: "VIRTUAL" },
    { mode: "edit", modality: "PHONE" },
  ],
  Stale: [
    ...badPreviews.map((change) => ({ mode: "delete" as const, change })),
    { mode: "delete", status: 401 },
    { mode: "delete", status: 503 },
  ],
  Restore: [
    { mode: "delete" },
    { mode: "delete", change: { assignments: [] } },
  ],
};
for (const scenario of Object.keys(traces) as Array<keyof typeof traces>) {
  it.each(cases[scenario].map((row, index) => [index, row] as const))(
    "editor " + scenario + " %i",
    async (_, { mode, invalid, status, receipt, change, modality }) => {
      const onChanged = vi.fn(),
        onUnauthorized = vi.fn();
      const ui = await mount(() =>
        AppointmentEditor({
          locale: "en-US",
          appointment: mode === "create" ? null : appointment,
          calendarId,
          mode,
          onChanged,
          onUnauthorized,
          onClose: vi.fn(),
        }),
      );
      const pending = Promise.withResolvers<Response>(),
        confirmed = Promise.withResolvers<Response>();
      const result =
        mode === "create"
          ? { id }
          : mode === "complete"
            ? { version: 3, completionRevision: 1 }
            : { version: 4 };
      const resolve = async (response: Response) =>
        act(async () => pending.resolve(response));
      const label = "Review affected assignees";
      const token = "a".repeat(64);
      const expectedPath = mode === "create" ? path : path + id + "/" + mode;
      for (const [action] of traces[scenario]) {
        switch (action) {
          case "fill":
            if (mode === "create") {
              for (const [key, value] of [
                [t.calendarId, calendarId],
                [t.title, "Taller"],
                [t.reason, "Revisión"],
                [t.place, "Sala"],
                [t.zone, "UTC"],
                [t.start, "2028-02-29T10:00:00Z"],
                [t.end, "2028-02-29T11:00:00Z"],
                [t.address, "Calle Azul"],
                [t.visibility, "SHARED"],
                [t.priority, "HIGH"],
              ])
                await ui.change(key, key === invalid ? "" : value);
              if (invalid === "CUSTOM") await ui.change(t.modality, "CUSTOM");
              if (invalid === "offset")
                await ui.change(t.start, "2028-02-29T10:00:00+05:00");
              if (invalid === "zone") await ui.change(t.zone, "Not/AZone");
              if (invalid === "end") await ui.change(t.end, "10:30");
              if (invalid === "range")
                await ui.change(t.end, "2028-02-29T09:59:00Z");
              if (modality === "VIRTUAL") {
                await ui.change(t.modality, modality);
                await ui.change("Meeting link", " https://example.test/call ");
              }
            }
            if (mode === "edit") {
              expect(ui.field(t.start).value).toBe(
                "2028-11-05T01:15:00.125-04:00",
              );
              expect(ui.field(t.end).value).toBe("2028-11-05T01:30:00-05:00");
              expect(ui.field(t.visibility).disabled).toBe(true);
              if (invalid !== "impact") await ui.change("I understand", "yes");
              if (invalid === "missingEnd") await ui.change(t.end, "");
              if (modality === "PHONE") {
                await ui.change(t.modality, modality);
                await ui.change("Phone number", " 5550100 ");
                await ui.change(t.removeEnd, "yes");
                expect(ui.field(t.end).disabled).toBe(true);
              }
            }
            expect(send).not.toHaveBeenCalled();
            break;
          case "invalid":
            await ui.submit();
            expect(send).not.toHaveBeenCalled();
            expect(ui.notice()).toContain(
              invalid === "range"
                ? t.invalidRange
                : ["offset", "end", "zone"].includes(invalid!)
                  ? t.invalidTime
                  : t.invalid,
            );
            break;
          case "submit": {
            send.mockReturnValueOnce(pending.promise);
            await ui.submit();
            expect(send).toHaveBeenCalledTimes(1);
            const [endpoint, body] = send.mock.calls[0];
            expect(endpoint).toBe(expectedPath);
            expect(body).toMatchObject({
              requestKey: expect.any(String),
              ...(mode === "create"
                ? { calendarId, visibility: "SHARED", priority: "HIGH" }
                : { baseVersion: 3 }),
            });
            if (mode === "edit")
              expect(body).toMatchObject({ discardReminders: true });
            if (mode === "cancel" || mode === "complete")
              expect(body).toMatchObject({ confirmed: true });
            if (modality === "PHONE") {
              expect(body).toMatchObject({
                modality,
                meetingLink: null,
                phoneNumber: "5550100",
              });
              expect(body).not.toHaveProperty("endsAt");
            }
            if (modality === "VIRTUAL")
              expect(body).toMatchObject({
                modality,
                phoneNumber: null,
                meetingLink: "https://example.test/call",
              });
            expect(ui.button(t.back)?.disabled).toBe(true);
            break;
          }
          case "refused":
            await resolve(new Response(null, { status }));
            expect(onChanged).not.toHaveBeenCalled();
            expect(ui.button(t.retry)).toBeUndefined();
            if (status === 401) expect(onUnauthorized).toHaveBeenCalledOnce();
            else
              expect(ui.notice()).toContain(
                status === 400
                  ? t.invalid
                  : status === 404
                    ? t.categoryUnavailable
                    : t.conflict,
              );
            break;
          case "overlap":
            await resolve(
              Response.json(
                {
                  code: "OVERLAP_CONFIRMATION_REQUIRED",
                  confirmationToken: token,
                },
                { status: 409 },
              ),
            );
            expect(ui.notice()).toContain(t.overlap);
            expect(send).toHaveBeenCalledTimes(1);
            expect(onChanged).not.toHaveBeenCalled();
            break;
          case "confirm":
            send.mockReturnValueOnce(confirmed.promise);
            await ui.press(t.confirmOverlap);
            expect(send).toHaveBeenLastCalledWith(expectedPath, {
              ...send.mock.calls[0][1],
              overlapConfirmation: token,
            });
            break;
          case "uncertain":
            if (scenario === "Overlap")
              await act(async () =>
                confirmed.reject(new Error("lost receipt")),
              );
            else
              await resolve(
                receipt
                  ? Response.json(receipt)
                  : new Response(null, { status }),
              );
            expect(onChanged).not.toHaveBeenCalled();
            expect(ui.notice()).toContain(
              status === 503
                ? mode === "complete"
                  ? t.completeUnavailable
                  : t.unavailable
                : t.uncertain,
            );
            expect(ui.button(t.back)?.disabled).toBe(true);
            break;
          case "retry": {
            const previous = send.mock.calls.at(-1)!;
            send.mockResolvedValueOnce(
              Response.json(result, { status: mode === "create" ? 201 : 200 }),
            );
            await ui.press(t.retry);
            expect(send.mock.calls.at(-1)).toEqual(previous);
            expect(onChanged).toHaveBeenCalledOnce();
            expect(ui.notice()).toContain(t.success);
            expect(ui.button(t.retry)).toBeUndefined();
            if (mode === "create") expect(ui.contents()).toContain(id);
            break;
          }
          case "preview":
            expect(ui.button(t.confirmDelete)?.disabled).toBe(true);
            get.mockReturnValueOnce(pending.promise);
            await ui.press(label);
            expect(get).toHaveBeenCalledWith(path + id + "/deletion-preview");
            expect(send).not.toHaveBeenCalled();
            break;
          case "changed":
            await resolve(
              status
                ? new Response(null, { status })
                : Response.json({ ...preview, ...change }),
            );
            if (status === 401) expect(onUnauthorized).toHaveBeenCalledOnce();
            else expect(ui.notice()[0]).toContain("Could not review");
            expect(ui.button(t.confirmDelete)?.disabled).toBe(true);
            expect(send).not.toHaveBeenCalled();
            break;
          case "current":
            await resolve(Response.json({ ...preview, ...change }));
            expect(ui.button(t.confirmDelete)?.disabled).toBe(false);
            expect(ui.contents()).toContain(
              change ? "No active assignees." : assignee,
            );
            break;
          case "remove":
            send.mockResolvedValueOnce(Response.json({ version: 4 }));
            await ui.submit();
            expect(send).toHaveBeenCalledWith(path + id + "/delete", {
              requestKey: expect.any(String),
              baseVersion: 3,
              confirmed: true,
              impactToken,
            });
            expect(onChanged).toHaveBeenCalledOnce();
            break;
          case "restore":
            await ui.press(t.restore);
            expect(ui.contents()).toContain(t.restoreWarning);
            expect(send).toHaveBeenCalledTimes(1);
            break;
          case "confirmRestore":
            send.mockResolvedValueOnce(Response.json({ version: 5 }));
            await ui.press(t.confirmRestore);
            expect(send).toHaveBeenLastCalledWith(path + id + "/restore", {
              baseVersion: 4,
              confirmed: true,
              requestKey: expect.any(String),
            });
            expect(send.mock.calls[1][1]).not.toHaveProperty(
              "requestKey",
              Reflect.get(send.mock.calls[0][1], "requestKey"),
            );
            expect(onChanged).toHaveBeenCalledTimes(2);
            expect(ui.button(t.restore)).toBeUndefined();
            break;
          default:
            throw Error(action);
        }
      }
    },
  );
}
for (const es of [true, false])
  for (const category of [true, false]) {
    const load = es
      ? category
        ? "Cargar categorías"
        : "Cargar modalidades"
      : category
        ? "Load categories"
        : "Load modalities";
    const more = es
      ? category
        ? "Más categorías"
        : "Cargar más"
      : category
        ? "More categories"
        : "Load more";
    const first = { id, name: "Taller", color: "blue" };
    const second = { id: assignee, name: "Visita", color: "red" };
    const bad = [
      { items: null },
      { items: [{ ...first, id: null }] },
      { items: [{ ...first, name: 5 }] },
      { nextCursor: 42 },
      ...(category
        ? [
            { items: [{ ...first, color: null }] },
            { items: [{ ...first, id: "invalid" }] },
            { nextCursor: "invalid" },
          ]
        : []),
    ];
    for (const scenario of Object.keys(catalogs) as Array<
      keyof typeof catalogs
    >) {
      if (
        (scenario === "Category" && !category) ||
        (scenario === "Modality" && category)
      )
        continue;
      const variations = scenario === "Recovery" ? (es ? [bad[0]] : bad) : [{}];
      it.each(variations.map((patch, index) => [index, patch] as const))(
        load + " " + scenario + " %i",
        async (_, patch) => {
          const onUnauthorized = vi.fn();
          const firstRead = Promise.withResolvers<Response>(),
            retry = Promise.withResolvers<Response>();
          const ownerId =
            scenario === "Expired" || scenario === "Recovery"
              ? undefined
              : calendarId;
          const endpoint = category
            ? ownerId
              ? "/api/v1/categories/owner/" + ownerId
              : "/api/v1/categories/"
            : "/api/v1/custom-modalities/" + (ownerId ?? "me");
          const base = {
            locale: es ? "es-MX" : "en-US",
            ownerId,
            disabled: false,
            onUnauthorized,
          } as const;
          function Categories() {
            const [selected, onChange] = useState<string[]>([]);
            return CreateCategorySelector({ ...base, selected, onChange });
          }
          function Modalities() {
            const [selected, onChange] = useState(es ? calendarId : "");
            return CustomModalitySelector({ ...base, selected, onChange });
          }
          const ui = await mount(category ? Categories : Modalities);
          const empty = { items: [], nextCursor: null };
          for (const [action] of catalogs[scenario]) {
            switch (action) {
              case "load":
                get.mockReturnValueOnce(firstRead.promise);
                await ui.press(load);
                expect(get).toHaveBeenCalledWith(endpoint);
                expect(ui.tags("fieldset")[0].disabled).toBe(true);
                break;
              case "unauthorized":
                await act(async () =>
                  firstRead.resolve(new Response(null, { status: 401 })),
                );
                expect(onUnauthorized).toHaveBeenCalledOnce();
                expect(ui.tags("input")).toHaveLength(0);
                break;
              case "malformed":
                await act(async () =>
                  firstRead.resolve(Response.json({ ...empty, ...patch })),
                );
                expect(ui.notice()).toContain(
                  es
                    ? "No se pudo cargar el catálogo."
                    : "Could not load the catalog.",
                );
                expect(ui.tags("input")).toHaveLength(0);
                break;
              case "retry":
                get.mockReturnValueOnce(retry.promise);
                await ui.press(load);
                expect(get).toHaveBeenCalledTimes(2);
                expect(get).toHaveBeenLastCalledWith(endpoint);
                break;
              case "empty":
                await act(async () => retry.resolve(Response.json(empty)));
                expect(ui.notice()).toEqual([]);
                expect(ui.tags("input")).toHaveLength(0);
                expect(ui.button(more)).toBeUndefined();
                if (category)
                  expect(ui.contents()).toContain(
                    es ? "No hay categorías." : "No categories.",
                  );
                break;
              case "receive":
                await act(async () =>
                  firstRead.resolve(
                    Response.json({ items: [first], nextCursor: assignee }),
                  ),
                );
                expect(ui.field("Taller").checked).toBe(false);
                if (!category && es)
                  expect(ui.contents()).toContain(
                    "Se conserva la modalidad existente.",
                  );
                break;
              case "select":
                await ui.change("Taller", id);
                expect(ui.field("Taller").checked).toBe(true);
                if (!category && es)
                  expect(ui.contents()).not.toContain(
                    "Se conserva la modalidad existente.",
                  );
                break;
              case "more":
                get.mockResolvedValueOnce(
                  Response.json({ ...empty, items: [second] }),
                );
                await ui.press(more);
                expect(get).toHaveBeenLastCalledWith(
                  endpoint + "/page/" + assignee,
                );
                expect(ui.field("Taller").checked).toBe(true);
                expect(ui.field("Visita").checked).toBe(false);
                expect(ui.button(more)).toBeUndefined();
                break;
              case "chooseAnother":
                await ui.change("Visita", assignee);
                expect(ui.field("Visita").checked).toBe(true);
                expect(ui.field("Taller").checked).toBe(category);
                break;
              case "uncheck":
                await ui.change("Taller", id);
                expect(ui.field("Taller").checked).toBe(false);
                expect(ui.field("Visita").checked).toBe(true);
                break;
              default:
                throw Error(action);
            }
          }
          expect(send).not.toHaveBeenCalled();
        },
      );
    }
  }
