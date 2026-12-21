import { act, mount, text } from "./coverage-mobile-controls";

import { it, expect, vi } from "vitest";

import { NotificationInbox } from "../src/NotificationInbox";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/inbox.json";

const get = vi.fn();
const id = "11111111-1111-4111-8111-111111111111";
const cursor = "22222222-2222-4222-8222-222222222222";
const createdAt = "2026-02-03T10:00:00Z";
const row = { id, createdAt, kind: "CHANGE_REQUEST_CREATED" };
const tail = Array.from({ length: 49 }, (_, i) => ({
  ...row,
  id:
    i === 48
      ? cursor
      : "20000000-0000-4000-8000-" + String(i).padStart(12, "0"),
  kind: "ASSIGNMENT_REASSIGNED_FROM",
}));
const firstPage = { items: [row, ...tail], nextCursor: cursor };
const title = "Agenda privada";
const details = [
  {
    kind: "ASSIGNMENT_REASSIGNED_TO",
    path: "assigned-appointment",
    data: { title, startsAt: createdAt },
    invalid: [{ title: false }, { startsAt: 4 }, { startsAt: "bad" }],
  },
  {
    kind: "ASSIGNMENT_REMINDERS_CONFIRMATION_REQUIRED",
    path: "reminder-confirmation",
    data: { title, appointmentId: cursor, version: 3 },
    invalid: [
      { appointmentId: 5 },
      { appointmentId: "bad" },
      { title: 0 },
      { version: 1.5 },
    ],
  },
  {
    kind: "ASSIGNMENT_COMPLETED",
    path: "assignment-progress",
    data: {
      title,
      appointmentId: cursor,
      assigneeId: id,
      revision: 2,
      currentVersion: 4,
    },
    invalid: [
      { appointmentId: null },
      { appointmentId: "bad" },
      { assigneeId: 1 },
      { assigneeId: "bad" },
      { title: null },
      { revision: 1.5 },
      { currentVersion: false },
    ],
  },
  {
    kind: "CHANGE_REQUEST_CREATED",
    path: "change-request",
    data: {
      id,
      appointmentId: cursor,
      status: "OPEN",
      reason: "Urgente",
      patch: { title: "Nuevo", place: "Sala B" },
      current: { title, place: "Sala A", reason: "Reunión", version: 3 },
      versionMatches: false,
    },
    invalid: [
      { id: 1 },
      { appointmentId: 1 },
      { status: null },
      { reason: 1 },
      { patch: null },
      { patch: "bad" },
      { patch: [] },
      { current: null },
      ...["title", "place", "reason", "version"].map((k) => ({
        current: { title, place: "A", reason: "B", version: 3, [k]: null },
      })),
      { versionMatches: 3 },
    ],
  },
];
const kinds = [
  ["CHANGE_REQUEST_CREATED", "New request", "Solicitud nueva"],
  ["CHANGE_REQUEST_REJECTED", "Request rejected", "Solicitud rechazada"],
  ["CHANGE_REQUEST_WITHDRAWN", "Request withdrawn", "Solicitud retirada"],
  ["CHANGE_REQUEST_APPLIED", "Request approved", "Solicitud aprobada"],
  ["ASSIGNMENT_REASSIGNED_TO", "New assignment", "Nueva asignación"],
  ["ASSIGNMENT_CREATED", "New assignment", "Nueva asignación"],
  ["ASSIGNMENT_REASSIGNED_FROM", "Assignment removed", "Asignación retirada"],
  [
    "ASSIGNMENT_REMINDERS_CONFIRMATION_REQUIRED",
    "Reminder confirmation pending",
    "Confirmación de recordatorios pendiente",
  ],
  ["ASSIGNMENT_ACKNOWLEDGED", "Assignee acknowledged", "Responsable enterado"],
  ["ASSIGNMENT_COMPLETED", "Assignee completed", "Responsable finalizó"],
];
type Kind = (typeof details)[number];
async function replay(
  scenario: keyof typeof traces,
  es: boolean,
  entry: Kind = details[3],
  failure?: Response,
) {
  const onUnauthorized = vi.fn();
  const session = { read: get } as Parameters<
    typeof NotificationInbox
  >[0]["session"];
  const ui = await mount(() => {
    const boundary = NotificationInbox({
      session,
      locale: es ? "es-MX" : "en-US",
      onUnauthorized,
    });
    if (!boundary) throw Error("Expected active session inbox");
    return boundary.type(boundary.props);
  });
  const refresh = es ? "Actualizar" : "Refresh";
  const view = es ? "Consultar detalle" : "View detail";
  const more = es ? "Cargar más" : "Load more";
  let pending: ReturnType<typeof Promise.withResolvers<Response>>;
  async function start(label: string, url: string) {
    pending = Promise.withResolvers<Response>();
    get.mockReturnValueOnce(pending.promise);
    const button = ui.button(label)!;
    expect(button.disabled).toBe(false);
    const before = get.mock.calls.length;
    await act(async () => {
      button.onPress!();
      button.onPress!();
    });
    expect(get).toHaveBeenCalledTimes(before + 1);
    expect(get).toHaveBeenLastCalledWith("/api/v1/notifications/" + url);
    expect(ui.buttons().every((b) => b.disabled)).toBe(true);
    if (!url || url.startsWith("page/"))
      expect(ui.notice()).toContain(
        es ? "Verificando el buzón…" : "Checking the inbox…",
      );
    else expect(ui.button(view)?.disabled).toBe(true);
    expect(ui.contents()).not.toContain(title);
  }
  async function finish(response: Response) {
    await act(async () => pending.resolve(response));
    expect(ui.button(refresh)?.disabled).toBe(false);
  }
  for (const [action] of traces[scenario]) {
    switch (action) {
      case "refresh":
        await start(refresh, "");
        break;
      case "first":
        await finish(
          Response.json({
            ...firstPage,
            items: [{ ...row, kind: entry.kind }, ...tail],
          }),
        );
        expect(
          ui
            .tags("Text")
            .filter((p) =>
              kinds.some((k) =>
                text(p.children).startsWith(k[es ? 2 : 1] + " · "),
              ),
            ),
        ).toHaveLength(50);
        expect(ui.button(more)).toBeDefined();
        break;
      case "next":
        await start(more, "page/" + cursor);
        break;
      case "appendPage": {
        const rest = kinds.slice(1).map(([kind], i) => ({
          kind,
          createdAt,
          id: "33333333-3333-4333-8333-33333333333" + i,
        }));
        await finish(Response.json({ items: rest, nextCursor: null }));
        expect(
          ui
            .tags("Text")
            .filter((p) =>
              kinds.some((k) =>
                text(p.children).startsWith(k[es ? 2 : 1] + " · "),
              ),
            ),
        ).toHaveLength(kinds.length + 49);
        for (const labels of kinds)
          expect(ui.contents()).toContain(labels[es ? 2 : 1]);
        expect(
          ui.buttons().filter((b) => text(b.children) === view),
        ).toHaveLength(9);
        expect(ui.button(more)).toBeUndefined();
        break;
      }
      case "detail":
      case "reopen":
        await start(view, id + "/" + entry.path);
        break;
      case "show":
        await finish(Response.json(entry.data));
        expect(ui.contents()).toContain(title);
        if (entry.path === "assignment-progress") {
          expect(ui.contents()).toContain(
            es ? "Versión del aviso: 2" : "Event version: 2",
          );
          expect(ui.contents()).toContain(
            es ? "Versión actual: 4" : "Current version: 4",
          );
        }
        if (entry.path === "reminder-confirmation")
          expect(ui.contents()).toContain(es ? "Versión 3" : "Version 3");
        if (entry.path === "change-request") {
          expect(ui.notice()).toContain(
            es
              ? "La cita cambió desde esta solicitud."
              : "The appointment changed since this request.",
          );
          expect(ui.contents()).toContain(
            es ? "Propuesto: Nuevo" : "Proposed: Nuevo",
          );
          expect(ui.contents()).toContain(
            es ? "Actual: Sala A" : "Current: Sala A",
          );
        }
        break;
      case "replaceList":
        await start(refresh, ""); // fall through to the empty replacement
      case "empty":
        await finish(Response.json({ items: [], nextCursor: null }));
        expect(ui.contents()).toContain(
          es ? "No hay notificaciones." : "No notifications.",
        );
        break;
      case "refusePage":
      case "lost":
        await finish(failure!);
        expect(ui.notice()).toEqual([
          es ? "El buzón no está disponible." : "The inbox is unavailable.",
        ]);
        expect(onUnauthorized).toHaveBeenCalledTimes(
          failure!.status === 401 ? 1 : 0,
        );
        break;
      case "badPage":
        await finish(failure!);
        expect(ui.notice()).toEqual([
          es ? "No se pudo cargar el buzón." : "Could not load the inbox.",
        ]);
        break;
      case "missing":
      case "malformed": {
        await finish(failure!);
        const missing = es
          ? "Este aviso ya no está disponible."
          : "This notice is no longer available.";
        expect(ui.notice()).toEqual([
          action === "missing"
            ? missing
            : es
              ? "No se pudo cargar el detalle."
              : "Could not load the detail.",
        ]);
        expect(
          ui
            .tags("Text")
            .filter((p) =>
              kinds.some((k) =>
                text(p.children).startsWith(k[es ? 2 : 1] + " · "),
              ),
            ),
        ).toHaveLength(action === "missing" ? 49 : 50);
        if (action === "missing") expect(ui.button(view)).toBeUndefined();
        else expect(ui.button(view)?.disabled).toBe(false);
        break;
      }
      default:
        throw Error(action);
    }
  }
  expect(ui.contents()).not.toContain(title);
  if (!["Failed", "Missing", "Final"].includes(scenario)) {
    expect(
      ui
        .tags("Text")
        .filter((p) =>
          kinds.some((k) => text(p.children).startsWith(k[es ? 2 : 1] + " · ")),
        ),
    ).toHaveLength(0);
    expect(ui.button(more)).toBeUndefined();
  }
  if (failure?.status !== 401) expect(onUnauthorized).not.toHaveBeenCalled();
}
const status = (code: number) => new Response(null, { status: code });
for (const es of [true, false]) {
  const locale = es ? "es" : "en";
  for (const key of ["Final", "Empty"] as const)
    it(locale + " inbox " + key, () => replay(key, es));
  for (const code of [401, 403])
    it(locale + " page " + code, () =>
      replay("Denied", es, undefined, status(code)),
    );
  it(locale + " list unavailable", () =>
    replay("Error", es, undefined, status(503)),
  );
  for (const entry of details) {
    const label = locale + " " + entry.path;
    it(label + " replacement", () => replay("Replaced", es, entry));
    for (const code of [401, 403])
      it(label + " revoked " + code, () =>
        replay(code === 401 ? "Revoked" : "Missing", es, entry, status(code)),
      );
    it(label + " gone", () => replay("Missing", es, entry, status(404)));
    it(label + " unavailable", () => replay("Failed", es, entry, status(503)));
  }
}
for (const entry of details)
  for (const [i, invalid] of entry.invalid.entries()) {
    it(entry.path + " malformed detail " + i, () =>
      replay(
        "Failed",
        false,
        entry,
        Response.json({ ...entry.data, ...invalid }),
      ),
    );
  }
for (const [i, invalid] of [
  { items: null },
  { nextCursor: 1 },
  { nextCursor: "bad" },
  ...[
    { id: null },
    { id: "bad" },
    { createdAt: 1 },
    { createdAt: "bad" },
    { kind: "UNKNOWN" },
  ].map((value) => ({ items: [{ ...row, ...value }] })),
].entries()) {
  it("invalid list " + i, () =>
    replay(
      "Error",
      false,
      undefined,
      Response.json({ ...firstPage, ...invalid }),
    ),
  );
}
