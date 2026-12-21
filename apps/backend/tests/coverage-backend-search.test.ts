import { expect, it } from "vitest";
import {
  id,
  other,
  session,
  post,
  transaction,
} from "./coverage-backend-http.fixture.js";
import traces from "../../../docs/operacion/evidencias/I02/T-030d/search.json";
const startDate = "2026-06-01",
  endDate = "2026-06-04",
  rangeStart = startDate + "T00:00:00Z",
  rangeEnd = endDate + "T00:00:00Z";
for (const type of ["TIMED", "DATE_ONLY", "ALL_DAY"])
  for (const tolerant of [false, true])
    for (const [name, trace] of Object.entries(traces)) {
      it(name + " " + type + (tolerant ? " tolerant" : " exact"), async () => {
        const timed = type === "TIMED",
          url = "appointment-search" + (tolerant ? "/tolerant" : "");
        const row = (i: number) => ({
          id: id.slice(0, -3) + String(i).padStart(3, "0"),
          title: !tolerant || i === 1 ? "Café" : i === 2 ? "cafea" : "Taller",
          reason: "",
          place: "local privado",
          category_names: i === 3 ? ["CAFÉ"] : [],
          starts_at: new Date(rangeStart),
          ends_at: null,
          start_date: startDate,
          end_date: endDate,
          priority: "NORMAL",
          version: 1,
          cancelled_at: null,
          completed_at: null,
          recurrence: null,
        });
        let cursor: string | null = null;
        for (const [, state] of trace) {
          const invalid = state === "badRange",
            rows =
              state === "page"
                ? Array.from({ length: 51 }, (_, i) => row(i + 1))
                : state === "next"
                  ? [{ ...row(1), id: row(51).id }]
                  : [];
          const sets =
            state === "noCategory"
              ? [[]]
              : state === "missingAnchor"
                ? [[{ id }], []]
                : invalid || state === "expired" || state === "outage"
                  ? []
                  : [[{ id }], ...(cursor ? [[{ id: cursor }]] : []), rows];
          const done = session(state, ...sets);
          const res = await post(url, {
            type,
            categoryId: id,
            text: "cafe",
            ...(tolerant ? { maxEdits: 1 } : {}),
            ...(timed
              ? {
                  rangeStart,
                  rangeEnd: invalid ? rangeStart : rangeEnd,
                  assigneeId: other,
                }
              : { startDate, endDate: invalid ? startDate : endDate }),
            ...(cursor ? { cursor } : {}),
          });
          const status =
            state === "expired" || state === "revoked"
              ? 401
              : state === "missingAnchor" || invalid
                ? 400
                : state === "noCategory"
                  ? 404
                  : state === "outage"
                    ? 503
                    : 200;
          expect(res.status).toBe(status);
          done();
          if (invalid) expect(transaction).not.toHaveBeenCalled();
          if (status !== 200) {
            expect(await res.text()).toBe("");
            continue;
          }
          const result = await res.json();
          expect(result.nextCursor).toBe(state === "page" ? row(50).id : null);
          cursor = result.nextCursor;
          expect(result.items.map((x: { id: string }) => x.id)).toEqual(
            rows.slice(0, tolerant ? 3 : 50).map((r) => r.id),
          );
          for (const [i, item] of result.items.entries())
            expect(item).toEqual({
              id: rows[i].id,
              title: rows[i].title,
              type,
              cancelledAt: null,
              completedAt: null,
              priority: "NORMAL",
              version: 1,
              ...(timed
                ? { startsAt: new Date(rangeStart).toISOString(), endsAt: null }
                : {
                    startDate,
                    recurrence: null,
                    ...(type === "ALL_DAY" ? { endDate } : {}),
                  }),
            });
        }
      });
    }
