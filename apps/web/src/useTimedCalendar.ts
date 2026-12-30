import { useEffect, useRef, useState } from "react";
import { postReadWithSession } from "./http";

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
  refreshKey: unknown,
  onUnauthorized: () => void,
) {
  // Keep only the currently displayed interval while refreshing it. The
  // snapshot is presentation-only until the server confirms the new page.
  const range = start + "/" + end;
  const [page, setPage] = useState<{ range: string; items: Item[] } | null>(
    null,
  );
  const snapshot = page?.range === range ? page.items : undefined;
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
      const response = await postReadWithSession(
        "/api/v1/appointment-search/",
        body,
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
      if (active.current === turn) active.current = null;
    }
  }
  useEffect(() => {
    const turn = ++generation.current;
    setPage((old) => (old?.range === range ? old : null));
    setCursor(null);
    void load(turn);
    return () => {
      generation.current++;
    };
  }, [start, end, refreshKey]);
  function refresh() {
    const turn = ++generation.current;

    setCursor(null);
    void load(turn);
  }
  return {
    items: state === "loading" && !cursor ? [] : (snapshot ?? []),
    snapshot,
    cursor: snapshot ? cursor : null,
    // The new interval renders before its request effect runs.
    state:
      state === "ready" && snapshot === undefined
        ? ("loading" as const)
        : state,
    refresh,
    more: () => {
      if (cursor) void load(generation.current, cursor);
    },
    retry: () => void load(generation.current, cursor ?? undefined),
  };
}
