import { expect, it } from "vitest";
import { post, session, id, other } from "./coverage-backend-http.fixture.js";
import traces from "../../../docs/operacion/evidencias/I02/T-030d/availability.json";
for (const civil of [false, true])
  for (const [name, trace] of Object.entries(traces)) {
    it(name + (civil ? " civil" : " timed"), async () => {
      for (const [, state] of trace) {
        const day = (d: number) => "2026-06-0" + d,
          when = (d: number) => new Date(day(d) + "T00:00:00Z");
        const owner = state === "sameOwner" ? id : other,
          end = state === "invalid" ? 2 : 7;
        const body = civil
          ? { startDate: day(2), endDate: day(end) }
          : { startsAt: when(2), endsAt: when(end) };
        const rows = civil
          ? [
              [2, 4],
              [3, 4],
              [4, 5],
              [6, 7],
            ].map(([a, b]) => ({
              start_date: day(a),
              end_date: day(b),
              title: "private",
            }))
          : [{ starts_at: when(1), ends_at: when(8), id, title: "private" }];
        const done = session(
          state,
          ...(["busy", "revoked"].includes(state)
            ? [[{ status: "ACTIVE" }], rows]
            : state === "absent"
              ? [[]]
              : ["inactive", "removed"].includes(state)
                ? [[{ status: "REVOKED" }]]
                : []),
        );
        const res = await post(
          "availability/" + owner + (civil ? "/civil" : ""),
          body,
        );
        done();
        expect(res.status).toBe(
          state === "invalid"
            ? 400
            : state === "expired" || state === "revoked"
              ? 401
              : state === "outage"
                ? 503
                : state === "busy"
                  ? 200
                  : 404,
        );
        if (state === "busy")
          expect(await res.json()).toEqual({
            coverage: "incomplete",
            intervals: civil
              ? [
                  { startDate: day(2), endDate: day(5) },
                  { startDate: day(6), endDate: day(7) },
                ]
              : [
                  {
                    startsAt: when(2).toISOString(),
                    endsAt: when(7).toISOString(),
                  },
                ],
          });
        else expect(await res.text()).toBe("");
      }
    });
  }
