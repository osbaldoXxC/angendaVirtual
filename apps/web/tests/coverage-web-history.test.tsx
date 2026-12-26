import { act } from "react";
import { it, expect, vi } from "vitest";
import { mount } from "./coverage-web-controls";
import { AppointmentRevisions } from "../src/AppointmentRevisions";
import { AppointmentEvents } from "../src/AppointmentEvents";
import { HistoricalCorrectionHistory } from "../src/HistoricalCorrectionHistory";
import { CivilCompletionHistory } from "../src/CivilCompletionHistory";
import { ReminderHistory } from "../src/ReminderHistory";
import { getWithSession } from "../src/http";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/history.json";
vi.mock("../src/http", () => ({ getWithSession: vi.fn() }));
const get = vi.mocked(getWithSession);
const id = "11111111-1111-4111-8111-111111111111";
const actorId = "22222222-2222-4222-8222-222222222222";
const cursor = "33333333-3333-4333-8333-333333333333";
const occurredAt = "2026-03-01T10:00:00Z";
const content = { title: "Anual", reason: "Control", place: "Clínica" };
const audit = { actorId, occurredAt, operation: "EDIT" };
const sources = {
  revisions: {
    component: AppointmentRevisions,
    button: ["Historial", "History"],
    empty: ["Aún no hay cambios registrados", "No changes recorded yet"],
    item: {
      ...audit,
      version: 3,
      snapshot: { ...content, custom_modality_name: "Taller" },
      categoryNames: ["Salud"],
    },
    bad: [
      { version: 1.5 },
      { snapshot: null },
      { snapshot: "bad" },
      { categoryNames: 1 },
      { categoryNames: [1] },
    ],
  },
  events: {
    component: AppointmentEvents,
    button: ["Consultar eventos", "Load events"],
    empty: ["Sin eventos registrados", "No recorded events"],
    item: { ...audit, id },
    bad: [{ id: 2 }],
  },
  corrections: {
    component: HistoricalCorrectionHistory,
    button: ["Consultar correcciones", "Load corrections"],
    empty: ["Sin correcciones", "No corrections"],
    item: {
      revision: 3,
      actorId,
      occurredAt,
      previousContent: content,
      correctedContent: { ...content, title: "Semestral" },
      justification: "Ajuste",
    },
    bad: [
      { revision: 1.5 },
      { correctedContent: null },
      { previousContent: 1 },
      { justification: null },
      ...Object.keys(content).map((k) => ({
        previousContent: { ...content, [k]: null },
      })),
    ],
  },
  completion: {
    component: CivilCompletionHistory,
    button: ["Consultar finalización", "Load completion"],
    empty: ["Sin finalización registrada", "No completion recorded"],
    item: { actorId, completedAt: occurredAt, version: 3 },
    bad: [
      { actorId: 1 },
      { version: 1.5 },
      { completedAt: 1 },
      { completedAt: "bad" },
    ],
  },
  reminders: {
    component: ReminderHistory,
    button: ["Consultar historial", "Load history"],
    empty: ["No hay registros cancelados", "No cancelled records"],
    item: {
      id,
      recipientId: actorId,
      dueAt: occurredAt,
      cancelledAt: occurredAt,
      processedAt: null,
      revision: 3,
    },
    bad: [
      { id: "bad" },
      { recipientId: "bad" },
      { dueAt: 3 },
      { cancelledAt: "bad" },
      { processedAt: "bad" },
      { revision: 1.5 },
      { revision: 0 },
    ],
  },
};
type Kind = keyof typeof sources;
const status = (code: number) => new Response(null, { status: code });
async function replay(
  key: keyof typeof traces,
  kind: Kind,
  es: boolean,
  failure?: Response,
  civil = false,
) {
  const { component, button, empty, item } = sources[kind];
  const onUnauthorized = vi.fn();
  const ui = await mount(() =>
    component({
      locale: es ? "es-MX" : "en-US",
      appointmentId: id,
      civil,
      onUnauthorized,
    }),
  );
  const load = button[es ? 0 : 1],
    more = es ? "Cargar más" : "Load more";
  const single = kind === "completion";
  const base =
    kind === "reminders"
      ? "/api/v1/reminders/appointment/" + id + "/history"
      : "/api/v1/appointments/" +
        (civil || single ? "civil/" : "") +
        id +
        "/" +
        (kind === "corrections" ? "historical-corrections/history" : kind);
  const nextCursor =
    kind === "events" ? "next/page" : kind === "reminders" ? cursor : 2;
  const list = Promise.withResolvers<Response>(),
    next = Promise.withResolvers<Response>();
  const blank = () =>
    Response.json(
      single ? { completion: null } : { items: [], nextCursor: null },
    );
  if (kind === "revisions")
    get.mockImplementation(async (path) =>
      path.endsWith("/completion")
        ? Response.json({ completion: null })
        : blank(),
    );
  for (const [action] of traces[key]) {
    switch (action) {
      case "lookup":
        get.mockReturnValueOnce(list.promise);
        await ui.press(load);
        if (kind === "revisions") {
          expect(get).toHaveBeenNthCalledWith(1, base);
          expect(get).toHaveBeenNthCalledWith(
            2,
            base.replace("/revisions", "/historical-corrections/history"),
          );
        } else {
          expect(get).toHaveBeenCalledExactlyOnceWith(base);
          expect(ui.button(load)?.disabled).toBe(true);
        }
        break;
      case "fail":
        await act(async () => list.resolve(failure!));
        expect(ui.notice()[0]).toContain(es ? "No se pud" : "Could not load");
        expect(ui.contents()).not.toContain(actorId);
        expect(ui.button(more)).toBeUndefined();
        break;
      case "deny":
        await act(async () => list.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "empty":
        await act(async () => list.resolve(blank()));
        expect(ui.contents()).toContain(empty[es ? 0 : 1]);
        expect(ui.button(more)).toBeUndefined();
        break;
      case "single":
      case "first":
        await act(async () =>
          list.resolve(
            Response.json(
              single ? { completion: item } : { items: [item], nextCursor },
            ),
          ),
        );
        expect(ui.contents()).toContain(actorId);
        if (kind === "revisions") {
          expect(ui.contents()).toContain("Taller");
          expect(ui.contents()).toContain("Salud");
        }
        if (kind === "corrections") {
          expect(ui.contents()).toContain("Anual");
          expect(ui.contents()).toContain("Semestral");
          expect(ui.contents()).toContain("Ajuste");
        }
        if (kind === "events") expect(ui.contents()).toContain("EDIT");
        expect(!!ui.button(more)).toBe(!single);
        break;
      case "moreRows":
        get.mockReturnValueOnce(next.promise);
        await ui.press(more);
        expect(get).toHaveBeenLastCalledWith(
          base + "/page/" + encodeURIComponent(nextCursor),
        );
        expect(ui.button(more)?.disabled).toBe(true);
        break;
      case "nextPage": {
        const older = {
          ...item,
          ...(kind === "revisions"
            ? { version: 2, snapshot: {}, categoryNames: civil ? [] : null }
            : kind === "reminders"
              ? { id: cursor, revision: 2, processedAt: occurredAt }
              : kind === "events"
                ? { id: cursor, operation: "CREATE" }
                : { revision: 2 }),
        };
        await act(async () =>
          next.resolve(Response.json({ items: [older], nextCursor: null })),
        );
        expect(ui.tags(kind === "corrections" ? "article" : "li")).toHaveLength(
          2,
        );
        expect(ui.button(more)).toBeUndefined();
        if (kind === "revisions" && !civil)
          expect(ui.contents()).not.toContain(
            es ? "Historial no disponible" : "History unavailable",
          );
        if (kind === "reminders")
          expect(ui.contents()).toContain(es ? "Procesado" : "Processed");
        if (kind === "events") expect(ui.contents()).toContain("CREATE");
        break;
      }
      case "reload":
        if (kind === "revisions") {
          await ui.press(load);
          get.mockClear();
        }
        get.mockResolvedValueOnce(blank());
        await ui.press(load);
        if (kind === "revisions") expect(get).toHaveBeenNthCalledWith(1, base);
        else expect(get).toHaveBeenLastCalledWith(base);
        expect(ui.contents()).not.toContain(actorId);
        expect(ui.contents()).toContain(empty[es ? 0 : 1]);
        break;
      default:
        throw Error(action);
    }
  }
}
for (const kind of Object.keys(sources) as Kind[]) {
  const single = kind === "completion",
    numeric = kind === "revisions" || kind === "corrections";
  for (const es of [true, false]) {
    const name = kind + (es ? " es " : " en ");
    for (const key of [
      "Empty",
      "Expired",
      single ? "Single" : "Cleared",
    ] as const)
      it(name + key, () => replay(key, kind, es));
    if (numeric)
      it(name + "civil", () => replay("Cleared", kind, es, undefined, true));
    it(name + "unavailable", () => replay("Error", kind, es, status(503)));
  }
  const { item, bad } = sources[kind];
  const variants = [
    ...bad,
    ...(numeric || kind === "events"
      ? [{ actorId: 1 }, { occurredAt: 1 }, { occurredAt: "bad" }]
      : []),
    ...(kind === "revisions" || kind === "events" ? [{ operation: 1 }] : []),
  ];
  for (const [i, invalid] of variants.entries()) {
    const value = { ...item, ...invalid };
    it(kind + "invalid row " + i, () =>
      replay(
        "Error",
        kind,
        false,
        Response.json(
          single ? { completion: value } : { items: [value], nextCursor: null },
        ),
      ),
    );
  }
  if (!single)
    for (const [i, invalid] of [
      { items: 1 },
      { nextCursor: numeric ? "bad" : 1 },
      ...(kind === "reminders" ? [{ nextCursor: "bad" }] : []),
    ].entries())
      it(kind + "invalid page " + i, () =>
        replay(
          "Error",
          kind,
          false,
          Response.json({ items: [], nextCursor: null, ...invalid }),
        ),
      );
}
it("civil revision requires category history", () =>
  replay(
    "Error",
    "revisions",
    false,
    Response.json({
      items: [{ ...sources.revisions.item, categoryNames: null }],
      nextCursor: null,
    }),
    true,
  ));
