import { act, mount, text } from "./coverage-mobile-controls";

import { it, expect, vi } from "vitest";

import { Availability } from "../src/Availability";
import { CivilAvailability } from "../src/CivilAvailability";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/availability.json";

const send = vi.fn();
const id = "11111111-1111-4111-8111-111111111111";
const startDate = "2026-03-04",
  endDate = "2026-03-05";
const startsAt = startDate + "T10:00:00-06:00",
  endsAt = startDate + "T17:00:00Z";
const invalidDate = "2026-15-01T00:00:00Z";
const status = (code: number) => new Response(null, { status: code });
type Variant = {
  es?: boolean;
  failure?: Response;
  owner?: string;
  bounds?: string[];
  noRows?: boolean;
};
async function replay(
  key: keyof typeof traces,
  civil: boolean,
  { es = false, failure, owner = id, bounds, noRows = false }: Variant = {},
) {
  const locale = es ? ("es-MX" as const) : ("en-US" as const);
  const onUnauthorized = vi.fn();
  const session = { write: send } as Parameters<
    typeof Availability
  >[0]["session"];
  const ui = await mount(() =>
    civil
      ? CivilAvailability({ session, locale, ownerId: owner, onUnauthorized })
      : Availability({ session, locale, onUnauthorized }),
  );
  const start = civil
    ? es
      ? "Fecha inicial"
      : "Start date"
    : es
      ? "Inicio"
      : "Start";
  const end = civil
    ? es
      ? "Fecha final exclusiva"
      : "Exclusive end date"
    : es
      ? "Fin"
      : "End";
  const ownerLabel = es ? "Identificador del propietario" : "Owner identifier";
  const check = civil
    ? es
      ? "Consultar días"
      : "Check dates"
    : es
      ? "Consultar"
      : "Check";
  const [a, b] = bounds ?? (civil ? [startDate, endDate] : [startsAt, endsAt]);
  const interval = civil ? { startDate, endDate } : { startsAt, endsAt };
  const pending = Promise.withResolvers<Response>();
  const partial = es
    ? "Cobertura incompleta"
    : civil
      ? "Incomplete coverage"
      : "Coverage is incomplete";
  for (const [action] of traces[key]) {
    switch (action) {
      case "setBounds":
        if (!civil) {
          await ui.change(ownerLabel, owner);
          if (owner) expect(ui.child(CivilAvailability)?.ownerId).toBe(owner);
        }
        await ui.change(start, a);
        await ui.change(end, b);
        expect(send).not.toHaveBeenCalled();
        break;
      case "reject":
        await ui.press(check);
        expect(ui.notice()[0]).toContain(es ? "Revisa" : "Check");
        expect(send).not.toHaveBeenCalled();
        break;
      case "submit":
        send.mockReturnValueOnce(pending.promise);
        await act(async () => {
          const button = ui.button(check)!;
          button.onPress!();
          button.onPress!();
        });
        expect(send).toHaveBeenCalledExactlyOnceWith(
          "/api/v1/availability/" + id + (civil ? "/civil" : ""),
          interval,
        );
        expect(
          ui.button(civil ? check : es ? "Consultando…" : "Checking…")
            ?.disabled,
        ).toBe(true);
        break;
      case "denied":
      case "failed":
        await act(async () => pending.resolve(failure!));
        if (failure!.status === 401)
          expect(onUnauthorized).toHaveBeenCalledOnce();
        else
          expect(ui.notice()[0]).toContain(
            failure!.status === 404 && !civil
              ? es
                ? "El vínculo"
                : "The link"
              : es
                ? "No se pudo consultar"
                : "Could not check availability",
          );
        expect(
          ui
            .tags("Text")
            .filter((p) => text(p.children).includes(a + " – " + b)),
        ).toHaveLength(0);
        expect(ui.button(check)?.disabled).toBe(false);
        break;
      case "busy":
      case "partial":
      case "empty":
        await act(async () =>
          pending.resolve(
            Response.json({
              coverage: action === "partial" ? "incomplete" : "complete",
              intervals:
                action === "empty" || noRows
                  ? []
                  : [{ ...interval, title: "Hidden title" }],
            }),
          ),
        );
        expect(ui.contents()).not.toContain("Hidden title");
        expect(ui.contents()).toContain(
          action === "partial"
            ? partial
            : civil
              ? es
                ? "No hay otros tipos"
                : "There are no other appointment types"
              : es
                ? "Cobertura completa"
                : "Complete coverage",
        );
        if (action !== "empty" && !noRows) {
          expect(ui.contents()).toContain(a + " – " + b);
          expect(
            ui
              .tags("Text")
              .filter((p) => text(p.children).includes(a + " – " + b)),
          ).toHaveLength(1);
        } else if (!civil)
          expect(ui.contents()).toContain(
            es ? "No se devolvieron intervalos" : "No intervals were returned",
          );
        break;
      case "clear":
        await ui.change(civil ? start : ownerLabel, "");
        expect(ui.contents()).not.toContain(partial);
        expect(
          ui
            .tags("Text")
            .filter((p) => text(p.children).includes(a + " – " + b)),
        ).toHaveLength(0);
        break;
      default:
        throw Error(action);
    }
  }
}
for (const civil of [true, false]) {
  const name = civil ? "civil " : "timed ";
  for (const es of [true, false]) {
    const lang = name + (es ? "es " : "en ");
    for (const key of ["Cleared", "Empty", "Busy"] as const)
      it(lang + key, () => replay(key, civil, { es }));
    it(lang + "partial without rows", () =>
      replay("Cleared", civil, { es, noRows: true }),
    );
    it(lang + "no owner", () => replay("Invalid", civil, { es, owner: "" }));
    it(lang + "expired", () =>
      replay("Denied", civil, { es, failure: status(401) }),
    );
    it(lang + "server failure", () =>
      replay("Error", civil, { es, failure: status(503) }),
    );
    if (!civil)
      it(lang + "missing link", () =>
        replay("Denied", civil, { es, failure: status(404) }),
      );
  }
  const boundsList = civil
    ? [
        ["", endDate],
        [startDate, ""],
        [endDate, startDate],
      ]
    : [
        [startDate, endsAt],
        [startsAt, endDate],
        [invalidDate, endsAt],
        [startsAt, invalidDate],
        [startsAt, startDate + "T15:00:00Z"],
      ];
  for (const [i, bounds] of boundsList.entries())
    it(name + "invalid bounds " + i, () =>
      replay("Invalid", civil, { bounds }),
    );
  const invalid = civil
    ? [
        { startDate: "bad", endDate },
        { startDate, endDate: "bad" },
        { startDate, endDate: startDate },
      ]
    : [
        { startsAt: null, endsAt },
        { startsAt, endsAt: 4 },
        { startsAt: "bad", endsAt },
        { startsAt, endsAt: "bad" },
        { startsAt: invalidDate, endsAt },
        { startsAt, endsAt: startsAt },
      ];
  for (const [i, payload] of [
    { intervals: null },
    { coverage: "unknown" },
    ...invalid.map((x) => ({ intervals: [x] })),
  ].entries())
    it(name + "malformed " + i, () =>
      replay("Error", civil, {
        failure: Response.json({
          coverage: "complete",
          intervals: [],
          ...payload,
        }),
      }),
    );
}
