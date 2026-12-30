import { expect, it } from "vitest";
import {
  id,
  other,
  post,
  base,
  headers,
  calendar,
  session,
  clock,
} from "./coverage-backend-http.fixture.js";
import traces from "../../../docs/operacion/evidencias/I02/T-030d/agenda.json";
for (const [name, trace] of Object.entries(traces))
  it(name + " own calendar", async () => {
    let tag = "";
    for (const [, state] of trace) {
      const listing = [
        "list",
        "next",
        "invalidCursor",
        "lost",
        "noCalendar",
        "outage",
        "expired",
      ].includes(state);
      calendar.mockResolvedValue(
        state === "noCalendar"
          ? null
          : { id: state === "changed" ? id : other },
      );
      const row = {
        id,
        calendar_id: other,
        title: "Cita",
        reason: "Control",
        place: "Sala",
        address: null,
        modality: "IN_PERSON",
        custom_modality_id: null,
        custom_modality_name: null,
        meeting_link: null,
        phone_number: null,
        priority: "NORMAL",
        visibility: "PRIVATE",
        time_zone: "UTC",
        starts_at: clock(),
        ends_at: null,
        cancelled_at: null,
        completed_at: null,
        completion_revision: 0,
        version: 1,
      };
      const sets =
        state === "next"
          ? [[row], [{ ...row, id: other }]]
          : state === "invalidCursor"
            ? [[]]
            : state === "list" || state === "lost"
              ? [[row, { ...row, id: other }]]
              : [];
      const done = session(state === "lost" ? "revoked" : state, ...sets);
      const res = listing
        ? await post("appointments/list", {
            limit: 1,
            ...(state === "next" || state === "invalidCursor"
              ? { cursor: id }
              : {}),
          })
        : await fetch(base + "appointments/mine", {
            headers: {
              ...headers,
              ...(tag
                ? {
                    "If-None-Match":
                      state === "weak" ? '"other", W/' + tag : tag,
                  }
                : {}),
            },
          });
      done();
      const expected =
        state === "outage"
          ? 503
          : ["expired", "lost", "revoked"].includes(state)
            ? 401
            : state === "noCalendar"
              ? 404
              : state === "invalidCursor"
                ? 400
                : ["weak", "strong"].includes(state)
                  ? 304
                  : 200;
      expect(res.status).toBe(expected);
      if (expected !== 200) {
        expect(await res.text()).toBe("");
        expect(res.headers.get("etag")).toBe(expected === 304 ? tag : null);
        continue;
      }
      if (listing) {
        expect(await res.json()).toMatchObject({
          calendarId: other,
          items: [
            {
              id: state === "list" ? id : other,
              timeZone: "UTC",
              startsAt: clock().toISOString(),
              visibility: "PRIVATE",
              completionRevision: 0,
            },
          ],
          nextCursor: state === "list" ? id : null,
        });
      } else {
        expect(await res.json()).toEqual({
          calendarId: state === "changed" ? id : other,
          ownerId: id,
        });
        const next = res.headers.get("etag");
        expect(next).toBeTruthy();
        expect(next).not.toBe(tag);
        tag = next!;
      }
    }
  });
