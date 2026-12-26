import { useEffect, useRef, useState } from "react";
import type { createMobileSession } from "./session/mobile-session";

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
  session: ReturnType<typeof createMobileSession> | null,
  enabled: boolean,
  onUnauthorized: () => void,
  revision = 0,
) {
  const [items, setItems] = useState<CivilCalendarItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const generation = useRef(0);
  const flight = useRef(false);
  const unauthorized = useRef(onUnauthorized);
  unauthorized.current = onUnauthorized;
  async function load(turn: number, next?: string) {
    if (flight.current || !session || !enabled) return;
    flight.current = true;
    setState("loading");
    try {
      const response = await session.read(
        `/api/v1/appointments/civil/range/${encodeURIComponent(start)}/${encodeURIComponent(end)}${next ? `/${encodeURIComponent(next)}` : ""}`,
      );
      if (turn !== generation.current) return;
      if (!response || response.status === 401) {
        unauthorized.current();
        return;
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
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
      setState("ready");
    } catch {
      if (turn === generation.current) setState("error");
    } finally {
      if (turn === generation.current) flight.current = false;
    }
  }
  useEffect(() => {
    const turn = ++generation.current;
    flight.current = false;
    setItems([]);
    setCursor(null);
    if (enabled && session) void load(turn);
    return () => {
      generation.current++;
    };
  }, [start, end, session, enabled, revision]);
  return {
    items,
    cursor,
    state,
    refresh: () => {
      const turn = ++generation.current;
      flight.current = false;
      setItems([]);
      setCursor(null);
      void load(turn);
    },
    more: () => {
      if (cursor) void load(generation.current, cursor);
    },
    retry: () => void load(generation.current, cursor ?? undefined),
  };
}
