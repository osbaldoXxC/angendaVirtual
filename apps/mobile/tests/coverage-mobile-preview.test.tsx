import { mount } from "./coverage-mobile-controls";
import { test, expect, vi } from "vitest";

import { RecurrencePreview } from "../src/RecurrencePreview";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/preview.json";

const read = vi.fn(),
  write = vi.fn();
const start = "2026-01-01",
  end = "2026-03-01",
  second = "2026-01-15";
for (const locale of ["es-MX", "en-US"] as const) {
  const t = (es: string, en: string) => (locale === "es-MX" ? es : en);
  const calc = t("Calcular", "Calculate"),
    save = t(
      "Guardar borrador de serie (no activa citas)",
      "Save series draft (does not schedule appointments)",
    ),
    retry = t("Reintentar el mismo borrador", "Retry the same draft"),
    interval = t("Intervalo", "Interval");
  for (const [scenario, steps] of Object.entries(traces)) {
    const variants: Record<string, string[]> = {
      Invalid: ["0", "10001", "1.5", "count", "until", "window"],
      Failed: ["shape", "ordinal", "date", "server"],
      Confirmed: ["invalid", "network", "server"],
      Rejected: ["400", "404", "409"],
      Empty: ["null", "cursor"],
      Saved: ["NEVER", "UNTIL", "COUNT"],
    };
    for (const variant of variants[scenario] ?? ["default"])
      test([locale, scenario, variant].join(" "), async () => {
        const deny = vi.fn(),
          template = { title: "Sample" };
        const ui = await mount(() =>
          RecurrencePreview({
            session: { read, write } as Parameters<
              typeof RecurrencePreview
            >[0]["session"],
            locale,
            template,
            onUnauthorized: deny,
          }),
        );
        await ui.change(t("Fecha inicial", "Start date"), start);
        await ui.change(
          t("Fin exclusivo de la vista", "Exclusive preview end"),
          end,
        );
        await ui.press(t("Semanal", "Weekly"));
        await ui.change(interval, "2");
        const type =
          variant === "count" || variant === "COUNT"
            ? "COUNT"
            : variant === "until" || variant === "UNTIL"
              ? "UNTIL"
              : "NEVER";
        await ui.press(
          type === "COUNT"
            ? t("Por número de ocurrencias", "By occurrence count")
            : type === "UNTIL"
              ? t("En una fecha", "On a date")
              : t("✓ Sin fecha final", "✓ No end date"),
        );
        if (type === "COUNT")
          await ui.change(
            t("Número de ocurrencias", "Occurrence count"),
            variant === "count" ? "2147483648" : "4",
          );
        if (type === "UNTIL")
          await ui.change(
            t("Fecha final inclusiva", "Inclusive end date"),
            variant === "until" ? "2025-12-31" : end,
          );
        const rule = {
          startDate: start,
          frequency: "WEEKLY",
          interval: 2,
          end:
            type === "COUNT"
              ? { type, count: 4 }
              : type === "UNTIL"
                ? { type, date: end }
                : { type },
        };
        for (const [action] of steps) {
          switch (action) {
            case "rejectDates":
              if (variant === "window")
                await ui.change(
                  t("Consultar desde (opcional)", "Preview from (optional)"),
                  end,
                );
              else if (type === "NEVER") await ui.change(interval, variant);
              await ui.press(calc);
              expect(read).not.toHaveBeenCalled();
              expect(ui.notice()).toEqual([
                t(
                  "Revisa las fechas y los valores.",
                  "Check the dates and values.",
                ),
              ]);
              break;
            case "expirePreview":
              read.mockResolvedValueOnce(new Response(null, { status: 401 }));
              await ui.press(calc);
              expect(deny).toHaveBeenCalledOnce();
              expect(ui.button(save)).toBeUndefined();
              break;
            case "badPreview":
              read.mockResolvedValueOnce(
                Response.json(
                  {
                    occurrences:
                      variant === "shape"
                        ? {}
                        : [
                            {
                              date: variant === "date" ? null : start,
                              ordinal: 0,
                            },
                          ],
                    nextOrdinal: variant === "ordinal" ? 0.2 : null,
                  },
                  { status: variant === "server" ? 500 : 200 },
                ),
              );
              await ui.press(calc);
              expect(ui.notice()[0]).toContain(
                t("No se pudo calcular", "Could not calculate"),
              );
              expect(ui.button(save)).toBeUndefined();
              break;
            case "noDates":
              read.mockResolvedValueOnce(
                Response.json({
                  occurrences: [],
                  nextOrdinal: variant === "cursor" ? 20 : null,
                }),
              );
              await ui.press(calc);
              expect(ui.contents()).toContain(
                variant === "cursor"
                  ? t("hay más", "more remain")
                  : t("Sin fechas en", "No dates in"),
              );
              break;
            case "calculate":
              read.mockResolvedValueOnce(
                Response.json({
                  occurrences: [{ date: start, ordinal: 0 }],
                  nextOrdinal: 1,
                }),
              );
              await ui.press(calc);
              expect(read).toHaveBeenCalledWith(
                "/api/v1/appointments/civil/recurrence-preview",
                {
                  rule,
                  window: {
                    start,
                    end,
                    nextOrdinal: 0,
                    maxOccurrences: 50,
                    maxScanned: 1000,
                  },
                },
              );
              expect(
                ui
                  .tags("Text")
                  .filter(
                    (p) => p.children === start || p.children === second,
                  )[0].children,
              ).toBe(start);
              expect(write).not.toHaveBeenCalled();
              break;
            case "more":
              read.mockResolvedValueOnce(
                Response.json({
                  occurrences: [{ ordinal: 1, date: second }],
                  nextOrdinal: null,
                }),
              );
              await ui.press(t("Ver más", "Show more"));
              expect(read.mock.calls[1][1]).toMatchObject({
                rule,
                window: { nextOrdinal: 1 },
              });
              expect(
                ui
                  .tags("Text")
                  .filter((p) => p.children === start || p.children === second)
                  .map((p) => p.children),
              ).toEqual([start, second]);
              break;
            case "adjust":
              await ui.change(interval, "3");
              expect(
                ui
                  .tags("Text")
                  .filter((p) => p.children === start || p.children === second),
              ).toHaveLength(0);
              expect(ui.button(save)).toBeUndefined();
              break;
            case "rejectDraft":
              write.mockResolvedValueOnce(
                new Response(null, { status: Number(variant) }),
              );
              await ui.press(save);
              expect(ui.notice()[0]).toContain(
                t("Revisa los datos", "Check the appointment"),
              );
              expect(ui.button(retry)).toBeUndefined();
              break;
            case "expireDraft":
              write.mockResolvedValueOnce(new Response(null, { status: 401 }));
              await ui.press(save);
              expect(deny).toHaveBeenCalledOnce();
              expect(ui.notice()).toEqual([]);
              break;
            case "uncertain":
              if (variant === "network")
                write.mockRejectedValueOnce(Error("offline"));
              else
                write.mockResolvedValueOnce(
                  Response.json(
                    { id: "x", state: "ACTIVE" },
                    { status: variant === "server" ? 503 : 200 },
                  ),
                );
              await ui.press(save);
              expect(ui.notice()[0]).toContain(
                t("Resultado no confirmado", "Result unconfirmed"),
              );
              expect(ui.button(save)).toBeUndefined();
              break;
            case "save":
            case "retrySame":
              write.mockResolvedValueOnce(
                Response.json({ id: "sample-1", state: "DRAFT" }),
              );
              await ui.press(action === "save" ? save : retry);
              expect(write).toHaveBeenLastCalledWith(
                "/api/v1/civil-series-drafts/",
                {
                  template: { ...template, requestKey: expect.any(String) },
                  rule,
                },
              );
              if (action === "retrySame")
                expect(write.mock.calls[1][1]).toBe(write.mock.calls[0][1]);
              expect(ui.notice()).toEqual([
                t(
                  "Borrador guardado, sin activar: ",
                  "Draft saved, not active: ",
                ) + "sample-1",
              ]);
              expect(ui.button(retry)).toBeUndefined();
              break;
            default:
              throw Error(action);
          }
        }
      });
  }
}
