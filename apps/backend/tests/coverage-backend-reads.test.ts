import { expect, it } from "vitest";
import {
  id,
  other,
  origin,
  token,
  cookie,
  query,
  transaction,
  base,
} from "./coverage-backend-http.fixture.js";
import traces from "../../../docs/operacion/evidencias/I02/T-030d/reads.json";
const paths = {
  empty: [
    "appointments/civil/range/2026-06-01/2026-06-03",
    "appointments/civil/deleted",
    "appointments/deleted",
    "assistant-links",
    "change-requests",
    "reminders/mine",
    "notifications",
    "categories",
    "categories/owner/:other",
    "custom-modalities/me/retired",
    "custom-modalities/:id",
    "civil-series-drafts/list",
  ],
  missing: [
    "appointments/mine",
    "categories/owner/:id",
    "appointments/civil/:id",
    "appointments/civil/:id/completion",
    "appointments/civil/:id/revisions",
    "appointments/civil/:id/historical-corrections",
    "appointments/civil/:id/historical-corrections/history",
    "appointments/:id",
    "appointments/:id/comments",
    "appointments/:id/assignments",
    "appointments/:id/events",
    "appointments/:id/revisions",
    "appointments/:id/historical-corrections",
    "appointments/:id/historical-corrections/history",
    "appointments/:id/privatization-preview",
    "appointments/:id/deletion-preview",
    "categories/appointments/:id",
    "custom-modalities/me/:id/history",
    "change-requests/:id",
    "civil-series-drafts/:id",
    "civil-series-drafts/:id/inspection",
    "assigned-appointments/owner/:other",
    "assigned-appointments/owner/:other/appointment/:id",
    "shared-agendas/:other/appointments",
    "shared-agendas/:other/appointments/:id",
    "shared-agendas/:other/civil/item/:id",
    "shared-agendas/:other/civil/2026-06-01/2026-06-03",
    "reminders/received/owner/:other",
    "reminders/appointment/:id",
    "reminders/appointment/:id/history",
    "reminders/appointment/:id/recipients",
    "reminders/appointment/:id/pending-assignment-confirmations",
    "reminders/civil/appointment/:id",
    "notifications/:id/assigned-appointment",
    "notifications/:id/change-request",
    "notifications/:id/reminder-confirmation",
    "notifications/:id/assignment-progress",
  ],
};
for (const [kind, routes] of Object.entries(paths))
  for (const path of routes) {
    const url = path.replaceAll(":id", id).replaceAll(":other", other);
    for (const [name, trace] of Object.entries(traces)) {
      if (
        (name === "Empty" || name === "Missing") &&
        name.toLowerCase() !== kind
      )
        continue;
      if (
        name === "Revoked" &&
        kind !== "empty" &&
        path !== "appointments/mine"
      )
        continue;
      it(name + " GET " + path, async () => {
        transaction.mockClear();
        query.mockReset();
        let checks = 0;
        for (const [action, state] of trace) {
          if (action === "openSession") {
            query.mockImplementation((parts: TemplateStringsArray) => {
              const sql = parts.join("?").trim();
              if (
                path === "appointments/deleted" &&
                sql.startsWith("SELECT id FROM calendars")
              )
                return [{ id: other }];
              if (
                path === "categories/owner/:other" &&
                sql.includes("FROM owner_assistant_links")
              )
                return [{ status: "ACTIVE" }];
              if (sql.startsWith("SELECT id FROM auth_sessions"))
                return [{ id: other }];
              if (sql.startsWith("UPDATE auth_sessions")) {
                checks++;
                return checks > 1 && name === "Revoked"
                  ? []
                  : [{ user_id: id, id: other }];
              }
              return [];
            });
            continue;
          }
          if (action === "expiredSession") query.mockResolvedValue([]);
          if (action === "databaseFailure")
            query.mockRejectedValue(Error("private outage"));
          const response = await fetch(base + url, {
            headers: {
              Origin: origin,
              ...(state === "anonymous" ? {} : { Cookie: cookie }),
              ...(state === "ambiguous"
                ? { Authorization: "Bearer " + token }
                : {}),
              "If-None-Match": "*",
            },
          });
          const body = await response.text();
          expect(response.headers.get("cache-control")).toContain("no-store");
          expect(response.status).toBe(
            state === "offline"
              ? 503
              : state === "missing"
                ? 404
                : state === "empty"
                  ? 200
                  : 401,
          );
          if (state === "anonymous" || state === "ambiguous")
            expect(transaction).not.toHaveBeenCalled();
          else expect(query).toHaveBeenCalled();
          if (state === "revoked") expect(checks).toBe(2);
          if (state === "empty") {
            expect(checks).toBeGreaterThanOrEqual(2);
            expect(JSON.parse(body)).toMatchObject({
              items: [],
              nextCursor: null,
            });
          } else {
            expect(body).toBe("");
            expect(response.headers.has("etag")).toBe(false);
          }
        }
      });
    }
  }
