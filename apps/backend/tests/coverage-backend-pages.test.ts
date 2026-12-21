import { expect, it } from "vitest";
import {
  id,
  other,
  base,
  session,
  headers,
  clock,
} from "./coverage-backend-http.fixture.js";
import traces from "../../../docs/operacion/evidencias/I02/T-030d/pages.json";
for (const path of [
  "civil/range/2026-06-01/2026-06-04",
  "civil/deleted",
  id + "/events",
  id + "/revisions",
  "civil/" + id + "/revisions",
  id + "/historical-corrections/history",
  "civil/" + id + "/historical-corrections/history",
]) {
  const range = path.includes("range"),
    deleted = path === "civil/deleted",
    history = path.endsWith("history"),
    versions = path.endsWith("revisions"),
    cursorKey = versions ? "version" : history ? "revision" : "id",
    limit = range ? 100 : 50;
  const row = (i: number) => ({
    id: id.slice(0, -3) + String(i).padStart(3, "0"),
    version: limit + 2 - i,
    revision: limit + 2 - i,
    occurred_at: clock(),
    operation: "EDIT",
    actor_id: other,
    calendar_id: other,
    title: "Agenda",
    start_date: "2026-06-01",
    end_date: "2026-06-03",
    busy: true,
    temporal_type: i % 2 ? "ALL_DAY" : "DATE_ONLY",
    deleted_at: clock(),
    previous_content: { title: "Antes" },
    corrected_content: { title: "Después" },
    justification: "Motivo",
    snapshot: { title: "Agenda" },
    category_names: [],
    privateNote: "hidden",
  });
  for (const [name, trace] of Object.entries(traces)) {
    if (name === "Removed" && path === id + "/revisions") continue;
    it(name + " " + path, async () => {
      let cursor: string | number | null = null;
      for (const [, state] of trace) {
        if (state === "badCursor") cursor = "bad";
        const sets: unknown[][] = [];
        const rows =
          state === "page"
            ? Array.from({ length: limit + 1 }, (_, i) => row(i + 1))
            : [row(limit + 1)];
        if (state !== "badCursor") {
          if (!range && !deleted) sets.push([{ id }]);
          if (cursor && path !== id + "/revisions")
            sets.push(state === "removed" ? [] : [row(limit)]);
          if (state !== "removed") sets.push(rows);
        }
        const done = session(state, ...sets);
        const res: Response = await fetch(
          base +
            "appointments/" +
            path +
            (cursor ? (range ? "/" : "/page/") + cursor : ""),
          { headers },
        );
        done();
        const expected =
          state === "badCursor" || state === "removed"
            ? 400
            : state === "revoked"
              ? 401
              : 200;
        expect(res.status).toBe(expected);
        if (expected !== 200) {
          expect(await res.text()).toBe("");
          continue;
        }
        const data = await res.json();
        expect(
          data.items.map((x: Record<string, unknown>) => x[cursorKey]),
        ).toEqual(rows.slice(0, limit).map((r) => r[cursorKey]));
        expect(JSON.stringify(data)).not.toContain("hidden");
        if (range && state === "page") {
          expect(data.items[0]).toMatchObject({
            busy: true,
            endDate: "2026-06-03",
          });
          expect(data.items[1]).not.toHaveProperty("endDate");
        }
        if (history)
          expect(data.items[0].correctedContent).toEqual({ title: "Después" });
        if (versions)
          expect(data.items[0].snapshot).toEqual({ title: "Agenda" });
        if (deleted)
          expect(data.items[0].restorableUntil).toBe(
            new Date(clock().getTime() + 90 * 86400000).toISOString(),
          );
        expect(data.nextCursor).toEqual(
          state === "page" ? row(limit)[cursorKey] : null,
        );
        cursor = data.nextCursor;
      }
    });
  }
}
