import { createRequire } from "node:module";
import { expect, it, vi } from "vitest";
import traces from "../../docs/operacion/evidencias/I02/T-030a/traces.json" with { type: "json" };

// Both clients use the web workspace's React renderer for these headless hooks.
const web = createRequire(
  new URL("../../apps/web/package.json", import.meta.url),
);
export const react = web("react");
const { createRoot } = web("react-dom/client");
const { act, createElement } = react;
type Calendar = {
  items: { id: string }[];
  cursor: string | null;
  state: string;
  refresh(): void;
  more(): void;
  retry(): void;
};
type Read = (url: string, body?: unknown) => Promise<Response>;
const start = "2026-12-01",
  end = "2027-01-01";
const cursor = "page/2+";
const basic = {
  id: "one",
  title: "Consulta",
  priority: "NORMAL",
  cancelledAt: null,
  completedAt: null,
};
const time = "2026-12-05T10:00:00.000Z";
const later = "2026-12-05T11:00:00.000Z";
const errors: Record<string, unknown>[] = [
  { priority: "UNKNOWN" },
  { cancelledAt: "invalid" },
  { completedAt: "invalid" },
  { id: null },
  { title: 5 },
];
export function checkCalendar(
  kind: "civil" | "timed",
  setup: (
    read: Read,
    deny: () => void,
    start: string,
    end: string,
  ) => () => Calendar,
) {
  const civil = kind === "civil";
  const first = civil
    ? { ...basic, type: "DATE_ONLY", startDate: "2026-12-05" }
    : { ...basic, startsAt: time, endsAt: null };
  const last = {
    ...first,
    id: "two",
    cancelledAt: time,
    ...(civil ? { type: "ALL_DAY", endDate: "2026-12-06" } : { endsAt: later }),
  };
  const invalid = [
    ...errors,
    ...(civil
      ? [
          { type: "TIMED" },
          { startDate: "bad" },
          { type: "ALL_DAY", endDate: null },
        ]
      : [{ startsAt: "bad" }, { endsAt: "bad" }]),
  ];
  for (const [name, trace] of Object.entries(traces)) {
    const variants = name === "pagination" ? invalid : [{}];
    it.each(variants.map((patch) => [patch]))(
      kind + " " + name + " %j",
      async (patch) => {
        const denied = vi.fn();
        const requests: Array<(value: Response) => void> = [];
        const read = vi.fn((_url: string, _body?: unknown) => {
          return new Promise<Response>((resolve) => requests.push(resolve));
        });
        const hook = setup(read, denied, start, end);
        let current!: Calendar;
        function Probe() {
          current = hook();
          return null;
        }
        // A null-rendering component needs a root and event targets, but no element creation.
        const doc = { addEventListener() {}, activeElement: null };
        vi.stubGlobal("window", { HTMLIFrameElement: class {}, document: doc });
        vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
        const root = createRoot({
          nodeType: 1,
          tagName: "DIV",
          ownerDocument: doc,
          addEventListener() {},
        });
        const page = (items: unknown[], nextCursor: string | null = null) =>
          Response.json({ items, nextCursor });
        const expected: (string | undefined)[] = [undefined];
        try {
          await act(async () => {
            root.render(createElement(Probe));
          });
          let pending = 0;
          for (const { state, ...step } of trace) {
            const action = "action" in step ? step.action : undefined;
            await act(async () => {
              const send = (value: Response) => requests[pending++](value);
              switch (action) {
                case undefined:
                  break;
                case "firstPage":
                  send(page([first], cursor));
                  break;
                case "more":
                  current.more();
                  expected.push(cursor);
                  break;
                case "malformed":
                  send(page([{ ...last, ...patch }]));
                  break;
                case "retry":
                  current.retry();
                  expected.push(cursor);
                  break;
                case "lastPage":
                  send(page([last]));
                  break;
                case "refresh":
                  current.refresh();
                  expected.push(undefined);
                  break;
                case "lateUnauthorized":
                case "unauthorized":
                  send(new Response(null, { status: 401 }));
                  break;
                case "replacement":
                  send(page([{ ...first, id: "new", completedAt: later }]));
                  break;
                case "unavailable":
                  send(new Response(null, { status: 503 }));
                  break;
                case "retryInitial":
                  current.retry();
                  expected.push(undefined);
                  break;
                case "emptyPage":
                  send(page([]));
                  break;
                default:
                  throw Error("Unknown trace action " + action);
              }
            });
            expect(read).toHaveBeenCalledTimes(expected.length);
            const next = expected.at(-1);
            const [path, body] = read.mock.calls.at(-1)!;
            if (civil)
              expect(path).toBe(
                "/api/v1/appointments/civil/range/" +
                  start +
                  "/" +
                  end +
                  (next ? "/" + encodeURIComponent(next) : ""),
              );
            else {
              expect(path).toBe("/api/v1/appointment-search/");
              expect(body).toEqual({
                type: "TIMED",
                rangeStart: start,
                rangeEnd: end,
                ...(next ? { cursor: next } : {}),
              });
            }
            expect(current.items.map((x) => x.id)).toEqual(
              state.phase === "fresh"
                ? ["new"]
                : ["one", "two"].slice(0, state.rows),
            );
            expect(current.cursor).toBe(state.cursor ? cursor : null);
            expect(denied).toHaveBeenCalledTimes(state.denied ? 1 : 0);
            const status = ["error", "offline"].includes(state.phase)
              ? "error"
              : ["ready", "complete", "fresh", "empty"].includes(state.phase)
                ? "ready"
                : "loading";
            expect(current.state).toBe(status);
          }
          expect(pending).toBe(requests.length);
        } finally {
          await act(async () => root.unmount());
          vi.unstubAllGlobals();
        }
      },
    );
  }
}
