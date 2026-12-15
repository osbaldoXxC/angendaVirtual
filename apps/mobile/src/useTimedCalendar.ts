import { useEffect, useRef, useState } from "react";
import type { createMobileSession } from "./session/mobile-session";

type Item = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  priority: string;
  cancelledAt: string | null;
  completedAt: string | null;
};

/** Load only the displayed range. Pagination is scoped to these exact bounds. */
export function useTimedCalendar(
  start: string,
  end: string,
  session: ReturnType<typeof createMobileSession>,
  refreshKey: unknown,
  onUnauthorized: () => void,
) {
  const [items, setItems] = useState<Item[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const generation = useRef(0),
    active = useRef<number | null>(null),
    unauthorized = useRef(onUnauthorized);
  unauthorized.current = onUnauthorized;
  async function load(turn: number, next?: string) {
    if (active.current === turn) return;
    active.current = turn;
    setState("loading");
    try {
      const body = {
        type: "TIMED",
        rangeStart: start,
        rangeEnd: end,
        ...(next ? { cursor: next } : {}),
      };
      const response = await session.read("/api/v1/appointment-search/", body);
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
          (item: Item) =>
            typeof item.id === "string" &&
            typeof item.title === "string" &&
            typeof item.startsAt === "string" &&
            Number.isFinite(Date.parse(item.startsAt)) &&
            (item.endsAt === null ||
              (typeof item.endsAt === "string" &&
                Number.isFinite(Date.parse(item.endsAt)))) &&
            ["LOW", "NORMAL", "HIGH", "URGENT"].includes(item.priority) &&
            (item.cancelledAt === null ||
              (typeof item.cancelledAt === "string" &&
                Number.isFinite(Date.parse(item.cancelledAt)))) &&
            (item.completedAt === null ||
              (typeof item.completedAt === "string" &&
                Number.isFinite(Date.parse(item.completedAt)))),
        )
      )
        throw Error();
      setItems((old) => (next ? [...old, ...data.items] : data.items));
      setCursor(data.nextCursor);
      setState("ready");
    } catch {
      if (turn === generation.current) setState("error");
    } finally {
      if (active.current === turn) active.current = null;
    }
  }
  useEffect(() => {
    const turn = ++generation.current;
    setItems([]);
    setCursor(null);
    void load(turn);
    return () => {
      generation.current++;
    };
  }, [start, end, session, refreshKey]);
  function refresh() {
    const turn = ++generation.current;
    setItems([]);
    setCursor(null);
    void load(turn);
  }
  return {
    items,
    cursor,
    state,
    refresh,
    more: () => {
      if (cursor) void load(generation.current, cursor);
    },
    retry: () => void load(generation.current, cursor ?? undefined),
  };
}
