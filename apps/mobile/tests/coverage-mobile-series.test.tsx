import { expect, it, vi } from "vitest";
import { act, mount, text } from "./coverage-mobile-controls";
import { SavedSeriesDrafts } from "../src/SavedSeriesDrafts";
import { SeriesProjection } from "../src/SeriesProjection";
import { EditSeriesDraft } from "../src/EditSeriesDraft";

import series from "../../../docs/operacion/evidencias/I02/T-030c/series.json";
import projections from "../../../docs/operacion/evidencias/I02/T-030c/projection.json";
import edits from "../../../docs/operacion/evidencias/I02/T-030c/edits.json";

const get = vi.fn(),
  read = vi.fn(),
  write = vi.fn();
const id = "11000000-0000-4000-8000-000000000001",
  second = "22000000-0000-4000-8000-000000000002";
const base = "/api/v1/civil-series-drafts/",
  path = base + id;
const start = "2028-02-29",
  end = "2028-04-01";
const template = {
  title: "Taller",
  reason: "Práctica",
  place: "Sala",
  startDate: start,
  type: "DATE_ONLY" as const,
  modality: "VIRTUAL",
  meetingLink: "https://example.test/demo",
  priority: "HIGH",
  visibility: "PRIVATE",
  categoryIds: [second],
};
const rule = {
  frequency: "WEEKLY",
  interval: 1,
  end: { type: "NEVER" as const },
};
const draft = { id, version: 4, state: "DRAFT", template, rule };
const page = { items: [draft], nextCursor: second };
const check = { id, version: 4, activationAvailable: false, issues: [] };
const status = (code: number) => new Response(null, { status: code });
const reply = (
  request: ReturnType<typeof Promise.withResolvers<Response>>,
  data: unknown,
) =>
  act(async () =>
    request.resolve(data instanceof Response ? data : Response.json(data)),
  );
const summaries = [
  null,
  [],
  { ...draft, id: "bad" },
  { ...draft, state: "LIVE" },
  { ...draft, version: 0 },
  { ...draft, template: null },
  { ...draft, rule: { frequency: "INVALID", interval: 1 } },
  { ...draft, rule: { ...rule, interval: 0 } },
];
const details = [
  { ...draft, id: second },
  ...[
    { reason: null },
    { place: null },
    { address: 1 },
    { customModalityId: 1 },
    { meetingLink: 1 },
    { phoneNumber: 1 },
    { modality: "bad" },
    { priority: "bad" },
    { visibility: "bad" },
    { type: "TIMED" },
    { type: "ALL_DAY", endDate: end },
    { categoryIds: ["bad"] },
  ].map((change) => ({ ...draft, template: { ...template, ...change } })),
  ...[null, { type: "UNTIL" }, { type: "COUNT", count: 0 }].map((end) => ({
    ...draft,
    rule: { ...rule, end },
  })),
];
const inspectCases = [
  {
    ...draft,
    template: {
      ...template,
      modality: "IN_PERSON",
      address: "Calle Azul",
      meetingLink: null,
      type: "ALL_DAY",
      endDate: "2028-03-01",
      busy: true,
    },
    rule: { ...rule, end: { type: "COUNT", count: 2 } },
  },
  {
    ...draft,
    template: {
      ...template,
      modality: "PHONE",
      meetingLink: null,
      phoneNumber: "5550100",
    },
    rule: { ...rule, end: { type: "UNTIL", date: end } },
  },
  draft,
];
const inputs: Record<keyof typeof series, unknown[]> = {
  List: [
    401,
    503,
    { items: null },
    { ...page, nextCursor: "bad" },
    ...summaries.map((item) => ({ items: [item], nextCursor: null })),
  ],
  Detail: [401, 404, ...details],
  Outdated: [
    401,
    503,
    null,
    ...[
      { id: second },
      { version: 5 },
      { activationAvailable: true },
      { issues: null },
      { issues: ["unknown"] },
    ].map((change) => ({ ...check, ...change })),
  ],
  Inspect: inspectCases,
  Back: [null],
  Conflict: [400, 404, 409],
  Retry: [503, "lost"],
};
for (const scenario of Object.keys(series) as Array<keyof typeof series>) {
  const variants = inputs[scenario].flatMap((input, index) =>
    index === 0 || scenario === "Inspect"
      ? [
          { input, es: false },
          { input, es: true },
        ]
      : [{ input, es: false }],
  );
  it.each(variants.map((item, n) => [n, item] as const))(
    "drafts " + scenario + " %i",
    async (_, { input, es }) => {
      const deny = vi.fn();
      const session = { read: get, write } as Parameters<
        typeof SavedSeriesDrafts
      >[0]["session"];
      const ui = await mount(() =>
        SavedSeriesDrafts({
          session,
          locale: es ? "es-MX" : "en-US",
          onUnauthorized: deny,
        }),
      );
      const listing = Promise.withResolvers<Response>(),
        opening = Promise.withResolvers<Response>(),
        inspection = Promise.withResolvers<Response>(),
        receipt = Promise.withResolvers<Response>();
      const discard = es ? "Descartar borrador" : "Discard draft",
        close = es ? "Cerrar" : "Close",
        retry = es ? "Reintentar" : "Retry";
      const bad = typeof input === "number" ? status(input) : input;
      for (const [action] of series[scenario]) {
        switch (action) {
          case "list":
            get.mockReturnValueOnce(listing.promise);
            await ui.press(es ? "Consultar borradores" : "Load drafts");
            expect(get).toHaveBeenCalledWith(base + "list");
            break;
          case "rejectList":
            await reply(listing, bad);
            if (input === 401) expect(deny).toHaveBeenCalledOnce();
            else
              expect(ui.notice()).toContain(
                es ? "No se pudieron cargar." : "Could not load drafts.",
              );
            expect(
              ui.buttons().filter((b) => text(b.children).includes(start)),
            ).toHaveLength(0);
            break;
          case "page":
            await reply(listing, page);
            expect(
              ui.button(
                "Taller · " +
                  start +
                  " · " +
                  (es ? "Semanal" : "Weekly") +
                  " / 1",
              ),
            ).toBeDefined();
            break;
          case "more":
            get.mockResolvedValueOnce(
              Response.json({
                items: [
                  {
                    ...draft,
                    id: second,
                    template: { ...template, title: "Otro" },
                  },
                ],
                nextCursor: null,
              }),
            );
            await ui.press(es ? "Más borradores" : "More drafts");
            expect(get).toHaveBeenLastCalledWith(base + "list/" + second);
            expect(
              ui.button(
                "Otro · " +
                  start +
                  " · " +
                  (es ? "Semanal" : "Weekly") +
                  " / 1",
              ),
            ).toBeDefined();
            break;
          case "open":
            get.mockReturnValueOnce(opening.promise);
            await ui.press(
              "Taller · " +
                start +
                " · " +
                (es ? "Semanal" : "Weekly") +
                " / 1",
            );
            expect(get).toHaveBeenLastCalledWith(path);
            expect(ui.button(discard)).toBeUndefined();
            break;
          case "rejectDetail":
            await reply(opening, bad);
            if (input === 401) expect(deny).toHaveBeenCalledOnce();
            else
              expect(ui.notice()).toContain(
                es
                  ? "El borrador no está disponible."
                  : "The draft is unavailable.",
              );
            expect(ui.button(discard)).toBeUndefined();
            break;
          case "detail":
            await reply(opening, scenario === "Inspect" ? input : draft);
            expect(ui.contents()).toContain(
              es
                ? "Inactivo: no hay citas programadas."
                : "Inactive: no appointments are scheduled.",
            );
            expect(ui.button(discard)).toBeDefined();
            break;
          case "inspect":
            get.mockReturnValueOnce(inspection.promise);
            await ui.press(
              es
                ? "Consultar comprobación orientativa"
                : "Check draft readiness",
            );
            expect(get).toHaveBeenLastCalledWith(path + "/inspection");
            break;
          case "outdated":
            await reply(inspection, bad);
            if (input === 401) expect(deny).toHaveBeenCalledOnce();
            else
              expect(ui.notice()[0]).toContain(
                es ? "El borrador pudo cambiar" : "The draft may have changed",
              );
            expect(write).not.toHaveBeenCalled();
            break;
          case "advisory":
            await reply(inspection, {
              ...check,
              issues: input === draft ? [] : ["CATEGORY_UNAVAILABLE"],
            });
            expect(ui.contents()).toContain(
              input === draft
                ? es
                  ? "Sin observaciones"
                  : "No issues found"
                : es
                  ? "Una categoría"
                  : "A category",
            );
            expect(write).not.toHaveBeenCalled();
            break;
          case "close":
            await ui.press(close);
            expect(ui.button(discard)).toBeUndefined();
            expect(
              ui.button(
                "Taller · " +
                  start +
                  " · " +
                  (es ? "Semanal" : "Weekly") +
                  " / 1",
              ),
            ).toBeDefined();
            break;
          case "discard":
            await ui.press(discard);
            expect(ui.button(close)?.disabled).toBe(true);
            expect(write).not.toHaveBeenCalled();
            break;
          case "back":
            await ui.press(es ? "Volver" : "Back");
            expect(ui.button(discard)).toBeDefined();
            expect(write).not.toHaveBeenCalled();
            break;
          case "confirm":
            write.mockReturnValueOnce(receipt.promise);
            await ui.press(es ? "Confirmar descarte" : "Confirm discard");
            expect(write).toHaveBeenCalledWith(path + "/discard", {
              baseVersion: 4,
              confirmed: true,
              requestKey: expect.any(String),
            });
            break;
          case "conflict":
            await reply(receipt, bad);
            expect(
              ui.button(
                "Taller · " +
                  start +
                  " · " +
                  (es ? "Semanal" : "Weekly") +
                  " / 1",
              ),
            ).toBeUndefined();
            expect(ui.button(retry)).toBeUndefined();
            expect(ui.notice()[0]).toContain(
              es ? "El borrador cambió" : "The draft changed",
            );
            break;
          case "uncertain":
            if (input === "lost")
              await act(async () => receipt.reject(Error("offline")));
            else await reply(receipt, bad);
            expect(
              ui.button(
                "Taller · " +
                  start +
                  " · " +
                  (es ? "Semanal" : "Weekly") +
                  " / 1",
              )?.disabled,
            ).toBe(true);
            expect(ui.notice()[0]).toContain(
              es ? "Resultado no confirmado" : "Result unconfirmed",
            );
            break;
          case "retry":
            write.mockResolvedValueOnce(status(204));
            await ui.press(retry);
            expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
            expect(
              ui.button(
                "Taller · " +
                  start +
                  " · " +
                  (es ? "Semanal" : "Weekly") +
                  " / 1",
              ),
            ).toBeUndefined();
            expect(
              ui.button(
                "Otro · " +
                  start +
                  " · " +
                  (es ? "Semanal" : "Weekly") +
                  " / 1",
              ),
            ).toBeDefined();
            expect(ui.notice()).toContain(
              es ? "Borrador descartado." : "Draft discarded.",
            );
            break;
          default:
            throw Error(action);
        }
      }
    },
  );
}
const occurrence = { ordinal: 0, type: "DATE_ONLY", startDate: start };
const projected = {
  state: "DRAFT",
  version: 4,
  occurrences: [occurrence],
  nextOrdinal: 1,
};
const projectionInputs: Record<keyof typeof projections, unknown[]> = {
  Invalid: [
    ["", end],
    [start, ""],
    [start, start],
    [end, start],
  ],
  Rejected: [401, 422, 500],
  Malformed: [
    { state: "ACTIVE" },
    { occurrences: null },
    { nextOrdinal: 0 },
    { nextOrdinal: 1.5 },
    ...[
      null,
      { ...occurrence, ordinal: -1 },
      { ...occurrence, startDate: "bad" },
      { ...occurrence, type: "ALL_DAY", endDate: end },
    ].map((x) => ({ occurrences: [x] })),
  ],
  Stale: [null],
  Change: [null],
  Empty: [null],
};
for (const scenario of Object.keys(projections) as Array<
  keyof typeof projections
>) {
  const variants = projectionInputs[scenario].flatMap((input, index) =>
    index === 0 || input === 422
      ? [
          { input, es: false },
          { input, es: true },
        ]
      : [{ input, es: false }],
  );
  it.each(variants.map((row, n) => [n, row] as const))(
    "projection " + scenario + " %i",
    async (_, { input, es }) => {
      const deny = vi.fn();
      const ui = await mount(() =>
        SeriesProjection({
          session: { read } as Parameters<
            typeof SeriesProjection
          >[0]["session"],
          locale: es ? "es-MX" : "en-US",
          draftId: id,
          draftVersion: 4,
          onUnauthorized: deny,
        }),
      );
      const initial = Promise.withResolvers<Response>(),
        more = Promise.withResolvers<Response>();
      const label = es ? "Calcular fechas" : "Calculate dates",
        next = es ? "Más fechas" : "More dates",
        from = es ? "Desde" : "From";
      const body = {
        start,
        end,
        nextOrdinal: 0,
        maxOccurrences: 50,
        maxScanned: 1000,
      };
      for (const [action] of projections[scenario]) {
        switch (action) {
          case "enter":
            await ui.change(from, Array.isArray(input) ? input[0] : start);
            await ui.change(
              es ? "Hasta exclusiva" : "Exclusive end",
              Array.isArray(input) ? input[1] : end,
            );
            expect(read).not.toHaveBeenCalled();
            break;
          case "invalid":
            await ui.press(label);
            expect(read).not.toHaveBeenCalled();
            expect(ui.notice()).toContain(
              es ? "Revisa el rango de fechas." : "Check the date range.",
            );
            break;
          case "project":
            read.mockReturnValueOnce(initial.promise);
            await ui.press(label);
            expect(read).toHaveBeenCalledWith(path + "/window", body);
            expect(ui.button(label)?.disabled).toBe(true);
            break;
          case "rejected":
            await reply(initial, status(Number(input)));
            if (input === 401) expect(deny).toHaveBeenCalledOnce();
            else
              expect(ui.notice()[0]).toContain(
                input === 422
                  ? es
                    ? "Una ocurrencia"
                    : "An occurrence"
                  : "Could not calculate",
              );
            break;
          case "malformed":
            await reply(initial, { ...projected, ...(input as object) });
            expect(ui.notice()[0]).toContain(
              es ? "No se pudo calcular" : "Could not calculate",
            );
            expect(
              ui
                .tags("Text")
                .filter((p) => /^\d{4}-\d\d-\d\d/.test(text(p.children))),
            ).toHaveLength(0);
            break;
          case "first":
            await reply(initial, projected);
            expect(ui.contents()).toContain(start);
            break;
          case "more":
            read.mockReturnValueOnce(more.promise);
            await ui.press(next);
            expect(read).toHaveBeenLastCalledWith(path + "/window", {
              ...body,
              nextOrdinal: 1,
            });
            break;
          case "stale":
            await reply(more, { ...projected, version: 5 });
            expect(
              ui
                .tags("Text")
                .filter((p) => /^\d{4}-\d\d-\d\d/.test(text(p.children))),
            ).toHaveLength(0);
            expect(ui.button(next)).toBeUndefined();
            expect(ui.notice()[0]).toContain(
              es ? "El borrador cambió" : "The draft changed",
            );
            break;
          case "nextPage":
            await reply(more, {
              ...projected,
              occurrences: [
                {
                  ordinal: 1,
                  type: "ALL_DAY",
                  startDate: "2028-03-07",
                  endDate: "2028-03-08",
                  busy: true,
                },
              ],
              nextOrdinal: null,
            });
            expect(
              ui
                .tags("Text")
                .filter((p) => /^\d{4}-\d\d-\d\d/.test(text(p.children))),
            ).toHaveLength(2);
            expect(ui.contents()).toContain(
              es ? "fin exclusivo" : "exclusive end",
            );
            break;
          case "changeRange":
            await ui.change(from, "2028-03-15");
            expect(
              ui
                .tags("Text")
                .filter((p) => /^\d{4}-\d\d-\d\d/.test(text(p.children))),
            ).toHaveLength(0);
            expect(ui.button(next)).toBeUndefined();
            break;
          case "scan":
            await reply(initial, { ...projected, occurrences: [] });
            expect(ui.contents()).toContain(
              es ? "Hay más fechas" : "More dates remain",
            );
            break;
          case "exhausted":
            read.mockResolvedValueOnce(
              Response.json({
                ...projected,
                occurrences: [],
                nextOrdinal: null,
              }),
            );
            await ui.press(next);
            expect(ui.contents()).toContain(
              es ? "Sin fechas en el rango." : "No dates in this range.",
            );
            expect(ui.button(next)).toBeUndefined();
            break;
          default:
            throw Error(action);
        }
      }
      expect(write).not.toHaveBeenCalled();
    },
  );
}
const invalidEdits = [
  [["Title", " "]],
  [["Place", ""]],
  [["Reason", ""]],
  ...["0", "10001", "1.5"].map((n) => [["Interval", n]]),
  ...["2027-02-29", "0000-02-01", "2028-13-01", "bad"].map((value) => [
    ["Start date", value],
  ]),
  [
    ["Type", "ALL_DAY"],
    ["Exclusive end date", start],
  ],
  [
    ["End", "UNTIL"],
    ["Until", "2028-02-28"],
  ],
  ...["0", "2147483648", "1.5"].map((n) => [
    ["End", "COUNT"],
    ["Occurrences", n],
  ]),
  [["Modality", "IN_PERSON"]],
  [["Modality", "CUSTOM"]],
];
const editInputs: Record<keyof typeof edits, string[][][]> = {
  Invalid: invalidEdits,
  Back: [[["Title", "Nueva"]]],
  Conflict: [[["Frequency", "YEARLY"]]],
  Unauthorized: [[["Place", "Sala nueva"]]],
  Retry: [
    [
      ["Modality", "PHONE"],
      ["Phone number", "5550100"],
      ["End", "COUNT"],
      ["Occurrences", "4"],
    ],
    [
      ["Type", "ALL_DAY"],
      ["Exclusive end date", "2028-03-02"],
      ["Busy", "yes"],
      ["Modality", "IN_PERSON"],
      ["Address", "Calle Azul"],
      ["End", "UNTIL"],
      ["Until", end],
    ],
    [
      ["Meeting link", " https://example.test/update "],
      ["Priority", "URGENT"],
      ["Visibility", "SHARED"],
      ["Interval", "3"],
      ["Frequency", "DAILY"],
    ],
  ],
};
for (const scenario of Object.keys(edits) as Array<keyof typeof edits>) {
  const variants = editInputs[scenario].map((changes) => ({
    changes,
    es: false,
  }));
  variants.push({
    changes: scenario === "Invalid" ? [["Título", " "]] : [["Título", "Nueva"]],
    es: true,
  });
  it.each(variants.map((row, n) => [n, row] as const))(
    "edit series " + scenario + " %i",
    async (_, { changes, es }) => {
      const onUpdated = vi.fn(),
        onUnauthorized = vi.fn(),
        onLockChange = vi.fn();
      const ui = await mount(() =>
        EditSeriesDraft({
          session: { write } as Parameters<
            typeof EditSeriesDraft
          >[0]["session"],
          draft,
          locale: es ? "es-MX" : "en-US",
          onUnauthorized,
          onLockChange,
          onUpdated,
        }),
      );
      const edit = es ? "Editar borrador" : "Edit draft",
        review = es ? "Revisar cambios" : "Review changes",
        save = es ? "Guardar cambios" : "Save changes";
      const pending = Promise.withResolvers<Response>();
      for (const [action] of edits[scenario]) {
        switch (action) {
          case "open":
            await ui.press(edit);
            expect(ui.field(es ? "Título" : "Title").value).toBe("Taller");
            break;
          case "edit":
            for (const [label, value] of changes) {
              const choices: Record<string, string> = {
                YEARLY: "Yearly",
                PHONE: "Phone",
                COUNT: "After a number of occurrences",
                ALL_DAY: "All day",
                IN_PERSON: "In person",
                CUSTOM: "Custom",
                UNTIL: "On a date",
                URGENT: "Urgent",
                SHARED: "Shared",
                DAILY: "Daily",
              };
              if (label === "Busy") {
                await ui.press("✓ Show as busy");
                await ui.press("Show as busy");
              } else if (choices[value]) await ui.press(choices[value]);
              else
                await ui.change(
                  label === "Until"
                    ? "Last date"
                    : label === "Occurrences"
                      ? "Number of occurrences"
                      : label,
                  value,
                );
            }
            expect(write).not.toHaveBeenCalled();
            break;
          case "invalid":
            await ui.press(review);
            expect(ui.notice()[0]).toContain(
              es ? "Revisa los campos" : "Check the fields",
            );
            expect(onLockChange).not.toHaveBeenCalled();
            expect(write).not.toHaveBeenCalled();
            break;
          case "review":
            await ui.press(review);
            expect(ui.button(review)).toBeUndefined();
            expect(ui.button(save)).toBeDefined();
            expect(onLockChange).toHaveBeenCalledWith(true);
            expect(write).not.toHaveBeenCalled();
            break;
          case "back":
            await ui.press(es ? "Volver" : "Back");
            expect(onLockChange).toHaveBeenLastCalledWith(false);
            expect(ui.field(es ? "Título" : "Title").value).toBe("Nueva");
            break;
          case "cancel":
            await ui.press(es ? "Cancelar" : "Cancel");
            expect(ui.button(edit)).toBeDefined();
            expect(write).not.toHaveBeenCalled();
            break;
          case "save": {
            write.mockReturnValueOnce(pending.promise);
            await ui.press(save);
            expect(write).toHaveBeenCalledWith(
              path + "/edit",
              expect.objectContaining({
                requestKey: expect.any(String),
                baseVersion: 4,
              }),
            );
            const body = write.mock.calls[0][1];
            if (es)
              expect(body).toMatchObject({ template: { title: "Nueva" } });
            else if (changes[0][1] === "PHONE") {
              expect(body).toMatchObject({
                template: { phoneNumber: "5550100", modality: "PHONE" },
                rule: { end: { type: "COUNT", count: 4 } },
              });
              expect(body).toHaveProperty("template.meetingLink", null);
            } else if (changes[0][1] === "ALL_DAY")
              expect(body).toMatchObject({
                template: {
                  busy: true,
                  endDate: "2028-03-02",
                  address: "Calle Azul",
                },
                rule: { end: { type: "UNTIL", date: end } },
              });
            else if (changes[0][0] === "Meeting link")
              expect(body).toMatchObject({
                template: {
                  meetingLink: "https://example.test/update",
                  priority: "URGENT",
                  visibility: "SHARED",
                },
                rule: { interval: 3, frequency: "DAILY" },
              });
            expect(onUpdated).not.toHaveBeenCalled();
            break;
          }
          case "conflict":
            await reply(pending, status(409));
            expect(onLockChange).toHaveBeenLastCalledWith(false);
            expect(ui.button(edit)).toBeDefined();
            expect(onUpdated).not.toHaveBeenCalled();
            break;
          case "unauthorized":
            await reply(pending, status(401));
            expect(onUnauthorized).toHaveBeenCalledOnce();
            expect(onUpdated).not.toHaveBeenCalled();
            break;
          case "uncertain":
            await reply(
              pending,
              es ? status(503) : { state: "DRAFT", version: 4 },
            );
            expect(ui.notice()[0]).toContain(
              es ? "Resultado no confirmado" : "Result unconfirmed",
            );
            expect(onLockChange).toHaveBeenLastCalledWith(true);
            expect(onUpdated).not.toHaveBeenCalled();
            break;
          case "retry":
            write.mockResolvedValueOnce(
              Response.json({ state: "DRAFT", version: 5 }),
            );
            await ui.press(es ? "Reintentar" : "Retry");
            expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
            expect(onUpdated).toHaveBeenCalledOnce();
            expect(onLockChange).toHaveBeenLastCalledWith(false);
            break;
          default:
            throw Error(action);
        }
      }
    },
  );
}
