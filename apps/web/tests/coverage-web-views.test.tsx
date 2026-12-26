import { act } from "react";
import { afterEach, test, expect, vi } from "vitest";
import { mount } from "./coverage-web-controls";
import { CalendarViews } from "../src/CalendarViews";
import { CivilCalendarDetail } from "../src/CivilCalendarDetail";
import { useCivilCalendar } from "../src/useCivilCalendar";
import { useTimedCalendar } from "../src/useTimedCalendar";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/views.json";
vi.mock("../src/useCivilCalendar", () => ({ useCivilCalendar: vi.fn() }));
vi.mock("../src/useTimedCalendar", () => ({ useTimedCalendar: vi.fn() }));
afterEach(() => {
  vi.useRealTimers();
});
for (const locale of ["es-MX", "en-US"] as const)
  for (const [scenario, steps] of Object.entries(traces)) {
    for (const source of ["Failed", "Loading", "Partial"].includes(scenario)
      ? ["civil", "timed"]
      : ["both"])
      test([locale, scenario, source].join(" "), async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date(2024, 1, 14, 12));
        const t = (es: string, en: string) => (locale === "es-MX" ? es : en);
        const timed = [
          {
            id: "first",
            title: "Point",
            startsAt: "2024-02-01T00:00:00",
            priority: "URGENT",
            completedAt: "done",
          },
          {
            id: "span",
            title: "Span",
            startsAt: "2024-01-31T20:00:00",
            endsAt: "2024-02-01T04:00:00",
            cancelledAt: "done",
          },
          { id: "bad", title: "Invalid", startsAt: "bad" },
        ];
        const civil = [
          {
            id: "date",
            title: "Single",
            type: "DATE_ONLY",
            startDate: "2024-02-01",
            completedAt: "done",
          },
          {
            id: "all",
            title: "All",
            type: "ALL_DAY",
            startDate: "2024-02-01",
            endDate: "2024-02-03",
            priority: "URGENT",
            cancelledAt: "done",
          },
        ];
        function result(kind: string, items: unknown[]) {
          const active = kind === source;
          return {
            items: scenario === "EmptyView" ? [] : items,
            state:
              active && scenario === "Loading"
                ? "loading"
                : active && scenario === "Failed"
                  ? "error"
                  : "ready",
            cursor: active && scenario === "Partial" ? "next" : null,
            refresh: vi.fn(),
            more: vi.fn(),
            retry: vi.fn(),
          };
        }
        const c = result("civil", civil),
          h = result("timed", timed),
          target = source === "civil" ? c : h;
        vi.mocked(useCivilCalendar).mockReturnValue(
          c as ReturnType<typeof useCivilCalendar>,
        );
        vi.mocked(useTimedCalendar).mockReturnValue(
          h as ReturnType<typeof useTimedCalendar>,
        );
        const onOpen = vi.fn(),
          onUnauthorized = vi.fn();
        const ui = await mount(() =>
          CalendarViews({
            locale,
            appointments: [],
            partial: false,
            onUnauthorized,
            onOpen,
            disabled: false,
          }),
        );
        const check = (start: string, end: string, n: number) => {
          expect(useCivilCalendar).toHaveBeenLastCalledWith(
            start,
            end,
            onUnauthorized,
          );
          expect(ui.tags("li")).toHaveLength(n);
        };
        expect(ui.tags("li")).toHaveLength(1);
        await ui.press(t("Mes", "Month"));
        const next = t("Período siguiente", "Next period");
        for (const [action] of steps) {
          switch (action) {
            case "month":
              check("2024-02-01", "2024-03-01", 29);
              expect(
                ui.tags("span").filter((s) => typeof s.children === "string"),
              ).toHaveLength(7);
              expect(
                ui.tags("button").filter((b) => b.children === "All"),
              ).toHaveLength(2);
              expect(ui.button("Invalid")).toBeUndefined();
              break;
            case "next":
              await ui.press(next);
              check("2024-03-01", "2024-04-01", 31);
              break;
            case "week":
              await ui.press(t("Semana", "Week"));
              check("2024-02-26", "2024-03-04", 7);
              break;
            case "previous":
              await ui.press(t("Período anterior", "Previous period"));
              check("2024-02-19", "2024-02-26", 7);
              break;
            case "today":
              await ui.press(t("Hoy", "Today"));
              check("2024-02-12", "2024-02-19", 7);
              break;
            case "day":
              await ui.press(t("Día", "Day"));
              check("2024-02-14", "2024-02-15", 1);
              break;
            case "forward":
              await ui.press(next);
              check("2024-02-15", "2024-02-16", 1);
              break;
            case "pick":
              await act(async () =>
                ui
                  .tags("button")
                  .find(
                    (b) =>
                      "className" in b && b.className === "calendar-open-day",
                  )!.onClick!(),
              );
              check("2024-02-01", "2024-02-02", 1);
              expect(ui.button("Span")).toBeDefined();
              break;
            case "openTimed":
              await ui.press("Point");
              expect(onOpen).toHaveBeenCalledWith("first");
              break;
            case "openCivil":
              await ui.press("Single");
              expect(ui.child(CivilCalendarDetail)?.appointmentId).toBe("date");
              break;
            case "lock":
              await act(async () =>
                ui.child(CivilCalendarDetail)!.onPendingChange(true),
              );
              await act(async () => ui.child(CivilCalendarDetail)!.onClose());
              expect(ui.child(CivilCalendarDetail)).toBeDefined();
              expect(ui.button("All")?.disabled).toBe(true);
              break;
            case "dismiss":
              await act(async () =>
                ui.child(CivilCalendarDetail)!.onPendingChange(false),
              );
              await act(async () => ui.child(CivilCalendarDetail)!.onClose());
              expect(ui.child(CivilCalendarDetail)).toBeUndefined();
              break;
            case "more":
              expect(ui.contents()).toContain(
                t("Vista parcial", "Partial view"),
              );
              await ui.press(
                source === "civil"
                  ? t("Más citas sin hora", "More appointments without a time")
                  : t("Más citas con hora", "More timed appointments"),
              );
              expect(target.more).toHaveBeenCalledOnce();
              break;
            case "load":
              expect(ui.contents()).toContain(
                t("Cargando citas", "Loading appointments"),
              );
              expect(
                ui.button(
                  source === "civil"
                    ? t(
                        "Actualizar citas sin hora",
                        "Refresh appointments without a time",
                      )
                    : t(
                        "Actualizar citas con hora",
                        "Refresh timed appointments",
                      ),
                )?.disabled,
              ).toBe(true);
              break;
            case "empty":
              expect(ui.contents()).toContain(
                t(
                  "No hay citas en este período.",
                  "No appointments in this period.",
                ),
              );
              await ui.press(
                t("Actualizar citas con hora", "Refresh timed appointments"),
              );
              await ui.press(
                t(
                  "Actualizar citas sin hora",
                  "Refresh appointments without a time",
                ),
              );
              expect(c.refresh).toHaveBeenCalledOnce();
              expect(h.refresh).toHaveBeenCalledOnce();
              break;
            case "retry":
              expect(ui.notice()).toHaveLength(1);
              await ui.press(t("Reintentar", "Retry"));
              expect(target.retry).toHaveBeenCalledOnce();
              break;
            default:
              throw Error(action);
          }
        }
      });
  }
