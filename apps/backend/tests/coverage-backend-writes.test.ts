import { expect, it } from "vitest";
import {
  id,
  other,
  origin,
  cookie,
  query,
  transaction,
  base,
} from "./coverage-backend-http.fixture.js";
import traces from "../../../docs/operacion/evidencias/I02/T-030d/writes.json";
const schemaFirst = [
  "change-requests/:id/reject",
  "change-requests/:id/withdraw",
  "appointments/list",
  "appointments/civil/recurrence-preview",
  "appointment-search",
  "appointment-search/tolerant",
  "availability/:id",
  "availability/:id/civil",
  "assistant-links/:id/revoke",
];
const authFirst = [
  "civil-series-drafts/:id/window",
  "assistant-invitations",
  "assistant-invitations/accept",
  "appointments/:id/comments",
  "appointments/:id/comments/:other/edit",
  "appointments/:id/comments/:other/delete",
];
const paths = [
  ...schemaFirst,
  ...authFirst,
  "appointments",
  "appointments/civil",
  "appointments/delegated/:other",
  "appointments/delegated-civil/:other",
  ...[
    "edit",
    "cancel",
    "complete",
    "share",
    "privatize",
    "delete",
    "restore",
    "historical-corrections",
  ].flatMap((s) => ["appointments/:id/" + s, "appointments/civil/:id/" + s]),
  "appointments/civil/:id/dates",
  "appointments/:id/assign",
  "appointments/:id/assignments/:other/remove",
  "assignments/:id/acknowledge",
  "assignments/:id/complete",
  "change-requests",
  "civil-series-drafts",
  "civil-series-drafts/:id/edit",
  "civil-series-drafts/:id/discard",
  "lab/:id/series",
  "custom-modalities/:id/create",
  "custom-modalities/:id/:other/edit",
  "custom-modalities/:id/:other/retire",
  "categories",
  "categories/:id/edit",
  "categories/:id/retire",
  "categories/appointments/:id",
  "reminders/confirm-assignment",
  "reminders/initial",
  "reminders/create",
  "reminders/cancel",
  "reminders/civil/create",
  "reminders/civil/cancel",
  "reminder-preferences/update",
];
for (const path of paths)
  for (const [name, trace] of Object.entries(traces)) {
    it(name + " POST " + path, async () => {
      transaction.mockClear();
      query.mockReset().mockResolvedValue([]);
      const url = base + path.replaceAll(":id", id).replaceAll(":other", other);
      for (const [action, state] of trace) {
        if (action === "preflight") {
          const pre = await fetch(url, {
            method: "OPTIONS",
            headers: {
              Origin: origin,
              "Access-Control-Request-Method": "POST",
              "Access-Control-Request-Headers": "Content-Type,X-Agenda-CSRF",
            },
          });
          expect(pre.status).toBe(204);
          expect(pre.headers.get("access-control-allow-origin")).toBe(origin);
          expect(pre.headers.get("access-control-allow-credentials")).toBe(
            "true",
          );
          expect(transaction).not.toHaveBeenCalled();
          continue;
        }
        const res = await fetch(url, {
          method: "POST",
          headers: {
            Origin: origin,
            ...(action === "omitCookie" ? {} : { Cookie: cookie }),
            ...(action === "omitCsrf" ? {} : { "X-Agenda-CSRF": "1" }),
            "Content-Type":
              action === "sendText" ? "text/plain" : "application/json",
          },
          body: JSON.stringify({ unexpected: true }),
        });
        const auth = authFirst.includes(path) && state === "invalid";
        expect(res.status).toBe(
          state === "forbidden"
            ? 403
            : state === "unsupported"
              ? 415
              : auth || (state === "anonymous" && !schemaFirst.includes(path))
                ? 401
                : 400,
        );
        expect(res.headers.get("cache-control")).toBe("no-store");
        expect(res.headers.has("etag")).toBe(false);
        expect(await res.text()).toBe("");
        if (auth) expect(query).toHaveBeenCalledTimes(1);
        else expect(transaction).not.toHaveBeenCalled();
      }
    });
  }
