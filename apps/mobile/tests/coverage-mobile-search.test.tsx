import { act, mount } from "./coverage-mobile-controls";

import { it, expect, vi } from "vitest";

import { AppointmentSearch } from "../src/AppointmentSearch";
import { DateRangeSearch } from "../src/DateRangeSearch";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/search.json";

const read = vi.fn();
const id = "11111111-1111-4111-8111-111111111111";
const second = "22222222-2222-4222-8222-222222222222";
const category = "33333333-3333-4333-8333-333333333333";
const assignee = "44444444-4444-4444-8444-444444444444";
const startDate = "2026-01-02",
  endDate = "2026-01-03";
const startsAt = startDate + "T10:00:00Z",
  endsAt = startDate + "T11:00:00Z";
const recurrence = {
  seriesId: second,
  ordinal: 2,
  nominalDate: startDate,
  sourceRevision: 1,
};
const common = { id, title: "Dentista", version: 2 };
const timed = { ...common, type: "TIMED", startsAt, endsAt };
const civil = { ...common, type: "ALL_DAY", startDate, endDate, recurrence };
const status = (code: number) => new Response(null, { status: code });
type Variant = {
  es?: boolean;
  type?: string;
  failure?: Response;
  full?: boolean;
  text?: string;
  bounds?: string[];
  badCategory?: boolean;
  badAssignee?: boolean;
  blocked?: boolean;
};
async function replay(
  key: keyof typeof traces,
  range: boolean,
  {
    es = false,
    type = "TIMED",
    failure,
    full = false,
    text = "Dentista",
    bounds,
    badCategory = false,
    badAssignee = false,
    blocked = false,
  }: Variant = {},
) {
  const onUnauthorized = vi.fn(),
    onOpenTimed = vi.fn();
  const component = range ? DateRangeSearch : AppointmentSearch;
  const ui = await mount(() =>
    component({
      session: { read } as Parameters<typeof AppointmentSearch>[0]["session"],
      locale: es ? "es-MX" : "en-US",
      onUnauthorized,
      onOpenTimed,
      openDisabled: blocked,
    }),
  );
  const rows = () =>
    ui.tags("Text").filter((p) => p.accessibilityRole === "button");
  const entry = (label: string) => rows().find((p) => p.children === label);
  const search = es ? "Buscar" : "Search",
    more = es ? "Cargar más" : "Load more";
  const textLabel = range
    ? es
      ? "Texto literal"
      : "Literal text"
    : es
      ? "Texto"
      : "Text";
  const timedQuery = type === "TIMED";
  const [a, b] =
    bounds ?? (timedQuery ? [startsAt, endsAt] : [startDate, endDate]);
  const row = {
    ...(timedQuery
      ? timed
      : type === "ALL_DAY"
        ? civil
        : { ...common, type, startDate, recurrence }),
    priority: "URGENT",
    completedAt: endsAt,
  };
  const url = "/api/v1/appointment-search/" + (full ? "tolerant/" : "");
  const query = {
    type,
    ...(text ? { text } : {}),
    ...(range
      ? timedQuery
        ? { rangeStart: a, rangeEnd: b }
        : { startDate: a, endDate: b }
      : {}),
    ...(full
      ? {
          maxEdits: 2,
          priority: "HIGH",
          categoryId: category,
          ...(timedQuery ? { assigneeId: assignee } : {}),
        }
      : {}),
  };
  const page = Promise.withResolvers<Response>();
  const list = Promise.withResolvers<Response>();
  for (const [action] of traces[key]) {
    switch (action) {
      case "filters":
        await ui.press(
          timedQuery
            ? es
              ? "✓ Con hora"
              : "✓ Timed"
            : type === "ALL_DAY"
              ? es
                ? "Todo el día"
                : "All day"
              : es
                ? "Solo fecha"
                : "Date only",
        );
        if (range) {
          await ui.change(es ? "Inicio del rango" : "Range start", a);
          await ui.change(es ? "Final exclusivo" : "Exclusive end", b);
        }
        if (full) {
          await ui.press(
            range
              ? es
                ? "Texto tolerante"
                : "Tolerant text"
              : es
                ? "Tolerante"
                : "Tolerant",
          );
          await ui.press("2");
          await ui.press(es ? "Alta" : "High");
          await ui.change(
            range
              ? es
                ? "Identificador de categoría"
                : "Category identifier"
              : es
                ? "Identificador de categoría (opcional)"
                : "Category identifier (optional)",
            badCategory ? "bad" : " " + category + " ",
          );
          if (timedQuery)
            await ui.change(
              range
                ? es
                  ? "Identificador de responsable"
                  : "Assignee identifier"
                : es
                  ? "Identificador de responsable vigente"
                  : "Active assignee identifier",
              badAssignee ? "bad" : assignee,
            );
        }
        await ui.change(textLabel, " " + text + " ");
        expect(read).not.toHaveBeenCalled();
        break;
      case "invalid":
        await ui.press(search);
        expect(read).not.toHaveBeenCalled();
        expect(ui.notice()[0]).toContain(
          range
            ? bounds
              ? es
                ? "Introduce ambos"
                : "Enter valid bounds"
              : es
                ? "Revisa el texto"
                : "Check the text"
            : es
              ? "La búsqueda tolerante"
              : "Tolerant search",
        );
        break;
      case "submit":
        read.mockReturnValueOnce(list.promise);
        await ui.press(search);
        expect(read).toHaveBeenCalledExactlyOnceWith(url, query);
        expect(ui.button(search)?.disabled).toBe(true);
        break;
      case "bad":
        await act(async () => list.resolve(failure!));
        expect(ui.notice()[0]).toContain(
          range
            ? es
              ? "No se pudo consultar"
              : "Could not search"
            : es
              ? "No se pudo completar"
              : "The search could not",
        );
        expect(rows()).toHaveLength(0);
        break;
      case "none":
      case "partial":
      case "first":
        await act(async () =>
          list.resolve(
            Response.json({
              items: action === "first" ? [row] : [],
              nextCursor: action === "none" ? null : "cursor",
            }),
          ),
        );
        if (action === "first") {
          expect(ui.contents()).toContain("Dentista");
          expect(ui.contents()).toContain(es ? "Realizada" : "Completed");
        } else
          expect(ui.contents()).toContain(
            action === "none"
              ? es
                ? "Sin resultados"
                : "No results"
              : es
                ? "Sin coincidencias"
                : "No matches yet",
          );
        expect(!!ui.button(more)).toBe(action !== "none");
        break;
      case "scan":
      case "paginate":
        read.mockReturnValueOnce(page.promise);
        await ui.press(more);
        expect(read).toHaveBeenLastCalledWith(url, {
          ...query,
          cursor: "cursor",
        });
        expect(ui.button(more)?.disabled).toBe(true);
        if (action === "scan") {
          await act(async () =>
            page.resolve(Response.json({ items: [row], nextCursor: null })),
          );
          expect(entry("Dentista")).toBeDefined();
          expect(ui.button(more)).toBeUndefined();
        }
        break;
      case "denied":
        await act(async () => page.resolve(failure!));
        expect(entry("Dentista")).toBeUndefined();
        expect(ui.button(more)).toBeUndefined();
        if (failure!.status === 401)
          expect(onUnauthorized).toHaveBeenCalledOnce();
        else
          expect(ui.notice()[0]).toContain(
            range
              ? es
                ? "No se pudo consultar"
                : "Could not search"
              : es
                ? "Esta búsqueda"
                : "This search",
          );
        break;
      case "nextPage":
        await act(async () =>
          page.resolve(
            Response.json({
              items: [
                {
                  ...row,
                  id: second,
                  title: "Consulta",
                  completedAt: null,
                  cancelledAt: startsAt,
                  priority: "LOW",
                  ...(timedQuery ? { endsAt: null } : { recurrence: null }),
                },
              ],
              nextCursor: null,
            }),
          ),
        );
        expect(rows()).toHaveLength(2);
        expect(ui.contents()).toContain(es ? "Cancelada" : "Cancelled");
        expect(ui.contents()).toContain(es ? "Urgente" : "Urgent");
        expect(ui.button(more)).toBeUndefined();
        if (!timedQuery)
          expect(ui.contents()).toContain(
            es ? "Ocurrencia de serie 3" : "Series occurrence 3",
          );
        if (type === "ALL_DAY")
          expect(ui.contents()).toContain(
            es ? "fin exclusivo" : "exclusive end",
          );
        break;
      case "open":
        expect(entry("Consulta")?.accessibilityState?.disabled).toBe(false);
        await act(async () => entry("Consulta")!.onPress!());
        if (timedQuery)
          expect(onOpenTimed).toHaveBeenCalledExactlyOnceWith(second);
        else {
          expect(onOpenTimed).not.toHaveBeenCalled();
          expect(rows()).toHaveLength(2);
        }
        break;
      case "reset":
        expect(entry("Dentista")?.accessibilityState?.disabled).toBe(blocked);
        await ui.change(textLabel, "Otro");
        expect(entry("Dentista")).toBeUndefined();
        expect(ui.button(more)).toBeUndefined();
        expect(read).toHaveBeenCalledTimes(1);
        break;
      default:
        throw Error(action);
    }
  }
  if (failure?.status !== 401) expect(onUnauthorized).not.toHaveBeenCalled();
}
for (const range of [true, false]) {
  const label = range ? "range " : "literal ";
  for (const es of [true, false]) {
    const lang = label + (es ? "es " : "en ");
    for (const type of ["TIMED", "DATE_ONLY", "ALL_DAY"])
      it(lang + type + " open", () =>
        replay("Opened", range, { es, type, full: true }),
      );
    it(lang + "empty", () =>
      replay("Empty", range, { es, text: range ? "" : "Dentista" }),
    );
    it(lang + "empty page with cursor", () => replay("Found", range, { es }));
    it(lang + "change filters", () =>
      replay("Cleared", range, { es, blocked: es }),
    );
    for (const code of [401, 403, 404])
      it(lang + "revoked " + code, () =>
        replay("Revoked", range, { es, failure: status(code) }),
      );
    it(lang + "server failure", () =>
      replay("BadPage", range, { es, failure: status(503) }),
    );
    for (const text of ["", "?!", "a".repeat(257)])
      it(lang + "invalid text length " + text.length, () =>
        replay("Invalid", range, { es, full: true, text }),
      );
    if (range)
      it(lang + "empty range", () =>
        replay("Invalid", true, { es, bounds: ["", ""] }),
      );
    else
      it(lang + "no filters", () =>
        replay("Invalid", false, {
          es,
          type: es ? "TIMED" : "ALL_DAY",
          text: "",
        }),
      );
  }
  for (const [i, invalid] of [
    { items: null },
    { nextCursor: 1 },
    ...[
      { id: 1 },
      { title: null },
      { type: "DATE_ONLY" },
      { startsAt: 4 },
      { startsAt: "bad" },
      ...(range
        ? [{ endsAt: 1 }, { endsAt: "bad" }, { id: "bad" }]
        : [{ version: 0.5 }, { recurrence: null }]),
    ].map((v) => ({ items: [{ ...timed, ...v }] })),
  ].entries())
    it(label + "timed payload " + i, () =>
      replay("BadPage", range, {
        failure: Response.json({
          items: [timed],
          nextCursor: null,
          ...invalid,
        }),
      }),
    );
  for (const [i, invalid] of [
    { startDate: 4 },
    { startDate: "bad" },
    { endDate: null },
    { endDate: "bad" },
    { recurrence: false },
    ...[
      { seriesId: 4 },
      { seriesId: "bad" },
      { ordinal: -1 },
      { ordinal: 1.2 },
      { nominalDate: 4 },
      { nominalDate: "bad" },
      { sourceRevision: 0 },
      { sourceRevision: 0.1 },
    ].map((v) => ({ recurrence: { ...recurrence, ...v } })),
  ].entries())
    it(label + "civil payload " + i, () =>
      replay("BadPage", range, {
        type: "ALL_DAY",
        failure: Response.json({
          items: [{ ...civil, ...invalid }],
          nextCursor: null,
        }),
      }),
    );
}
for (const [i, bounds] of [
  [startsAt, ""],
  [startDate, endsAt],
  [startsAt, endDate],
  ["badTZ", endsAt],
  [startsAt, "badTZ"],
  [endsAt, startsAt],
  [startsAt, startsAt],
].entries())
  it("timed bounds " + i, () => replay("Invalid", true, { bounds }));
for (const [i, bounds] of [
  [startsAt, endDate],
  [startDate, endsAt],
  [endDate, startDate],
].entries())
  it("civil bounds " + i, () =>
    replay("Invalid", true, { type: "DATE_ONLY", bounds }),
  );
for (const badCategory of [true, false])
  it("invalid " + (badCategory ? "category" : "assignee"), () =>
    replay("Invalid", true, {
      full: true,
      badCategory,
      badAssignee: !badCategory,
    }),
  );
