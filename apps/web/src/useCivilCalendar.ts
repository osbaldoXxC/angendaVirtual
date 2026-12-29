import { useEffect, useRef, useState } from "react";
import { getWithSession } from "./http";

export type CivilCalendarItem = {
  id: string;
  title: string;
  type: "DATE_ONLY" | "ALL_DAY";
  startDate: string;
  endDate?: string;
  priority: string;
  cancelledAt: string | null;
  completedAt: string | null;
};
export function civilMonth(year: number, month: number) {
  const date = (y: number, m: number) =>
    `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-01`;
  return {
    start: date(year, month + 1),
    end: date(month === 11 ? year + 1 : year, month === 11 ? 1 : month + 2),
  };
}
export function useCivilCalendar(
  start: string,
  end: string,
  onUnauthorized: () => void,
) {
  // Keep only the currently displayed interval while refreshing it. The
  // snapshot is presentation-only until the server confirms the new page.
  const range = start + "/" + end;
  const [page, setPage] = useState<{
    range: string;
    items: CivilCalendarItem[];
  } | null>(null);
  const snapshot = page?.range === range ? page.items : undefined;
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const generation = useRef(0);
  const flight = useRef(false);
  const unauthorized = useRef(onUnauthorized);
  unauthorized.current = onUnauthorized;
  async function load(turn: number, next?: string) {
    if (flight.current) return;
    flight.current = true;
    setState("loading");
    try {
      const response = await getWithSession(
        `/api/v1/appointments/civil/range/${encodeURIComponent(start)}/${encodeURIComponent(end)}${next ? `/${encodeURIComponent(next)}` : ""}`,
      );
      if (turn !== generation.current) return;
      if (response.status === 401) {
        setPage(null);
        setCursor(null);
        unauthorized.current();
        return;
      }
      if (response.status === 403) {
        setPage(null);
        setCursor(null);
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (turn !== generation.current) return;
      if (
        !Array.isArray(data.items) ||
        !(data.nextCursor === null || typeof data.nextCursor === "string") ||
        !data.items.every(
          (x: CivilCalendarItem) =>
            typeof x.id === "string" &&
            typeof x.title === "string" &&
            ["LOW", "NORMAL", "HIGH", "URGENT"].includes(x.priority) &&
            (x.type === "DATE_ONLY" || x.type === "ALL_DAY") &&
            /^\d{4}-\d{2}-\d{2}$/.test(x.startDate) &&
            (x.type !== "ALL_DAY" ||
              (typeof x.endDate === "string" &&
                /^\d{4}-\d{2}-\d{2}$/.test(x.endDate))) &&
            (x.cancelledAt === null ||
              (typeof x.cancelledAt === "string" &&
                Number.isFinite(Date.parse(x.cancelledAt)))) &&
            (x.completedAt === null ||
              (typeof x.completedAt === "string" &&
                Number.isFinite(Date.parse(x.completedAt)))),
        )
      )
        throw Error();
      setPage((old) => ({
        range,
        items:
          next && old?.range === range
            ? [...old.items, ...data.items]
            : data.items,
      }));
      setCursor(data.nextCursor);
      setState("ready");
    } catch {
      if (turn === generation.current) {
        if (!next) setPage(null);
        setState("error");
      }
    } finally {
      if (turn === generation.current) flight.current = false;
    }
  }
  useEffect(() => {
    const turn = ++generation.current;
    flight.current = false;
    setPage((old) => (old?.range === range ? old : null));
    setCursor(null);
    void load(turn);
    return () => {
      generation.current++;
    };
  }, [start, end]);
  return {
    items: state === "loading" && !cursor ? [] : (snapshot ?? []),
    snapshot,
    cursor: snapshot ? cursor : null,
    // The new interval renders before its request effect runs.
    state:
      state === "ready" && snapshot === undefined
        ? ("loading" as const)
        : state,
    refresh: () => {
      const turn = ++generation.current;
      flight.current = false;

      setCursor(null);
      void load(turn);
    },
    more: () => {
      if (cursor) void load(generation.current, cursor);
    },
    retry: () => void load(generation.current, cursor ?? undefined),
  };
}
