import { afterEach, test, expect, vi } from "vitest";
import { act, mount } from "./coverage-mobile-controls";
import { CalendarViews } from "../src/CalendarViews";
import { CivilCalendarDetail } from "../src/CivilCalendarDetail";
import { useCivilCalendar } from "../src/useCivilCalendar";
import { useTimedCalendar } from "../src/useTimedCalendar";
import traces from "../../../docs/operacion/evidencias/I02/T-030c/views.json";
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
        const session = {} as Parameters<typeof CalendarViews>[0]["session"];
        const ui = await mount(() =>
          CalendarViews({
            locale,
            appointments: [],
            session,
            onUnauthorized,
            onOpen,
            disabled: false,
          }),
        );
        const check = (start: string, end: string, n: number) => {
          expect(useCivilCalendar).toHaveBeenLastCalledWith(
            start,
            end,
            session,
            true,
            onUnauthorized,
            undefined,
          );
          expect(
            ui
              .tags("Text")
              .filter((p) => p.accessibilityRole === "header")
              .slice(1),
          ).toHaveLength(n);
        };
        const next = t("Siguiente", "Next");
        const entries = () =>
          ui.tags("Text").filter((p) => p.accessibilityRole === "button");
        const entry = (s: string) => entries().find((p) => p.children === s);
        for (const [action] of steps) {
          switch (action) {
            case "month":
              check("2024-02-01", "2024-03-01", 29);
              expect(
                ui.button(t("Mes", "Month"))?.accessibilityState?.selected,
              ).toBe(true);
              expect(entry("Span")).toBeDefined();
              expect(
                entries().filter((b) => b.children === "All"),
              ).toHaveLength(2);
              expect(entry("Invalid")).toBeUndefined();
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
              await ui.press(t("Anterior", "Previous"));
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
            case "openTimed":
              await act(async () => entry("Point")!.onPress!());
              expect(onOpen).toHaveBeenCalledWith("first");
              break;
            case "openCivil":
              await act(async () => entry("Single")!.onPress!());
              expect(ui.child(CivilCalendarDetail)?.appointmentId).toBe("date");
              break;
            case "lock":
              await act(async () =>
                ui.child(CivilCalendarDetail)!.onPendingChange(true),
              );
              await act(async () => ui.child(CivilCalendarDetail)!.onClose());
              expect(ui.child(CivilCalendarDetail)).toBeDefined();
              expect(entry("All")?.accessibilityState?.disabled).toBe(true);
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
                t("Vista parcial", "Partial view"),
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
              expect(entries()).toHaveLength(0);
              expect(ui.notice()).toHaveLength(0);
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
              expect(
                ui.tags("Text").filter((p) => p.accessibilityRole === "alert"),
              ).toHaveLength(1);
              await ui.press(t("Reintentar", "Retry"));
              expect(target.retry).toHaveBeenCalledOnce();
              break;
            default:
              throw Error(action);
          }
        }
      });
  }
