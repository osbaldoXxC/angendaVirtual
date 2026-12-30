import { it, expect } from "vitest";
import express from "express";
import { once } from "node:events";
import { calendarKey, sendCalendarPage } from "../src/agenda-cache.js";

it("isolates calendar validators by representation, account and session", async () => {
  const a = { userId: "one", sessionId: "session" };
  let actor = a;
  let items = ["test"];
  expect(calendarKey(a)).not.toBe(calendarKey({ ...a, userId: "other" }));
  expect(calendarKey(a)).not.toBe(calendarKey({ ...a, sessionId: "other" }));
  const server = express()
    .use(express.json())
    .all("/page", (req, res) => sendCalendarPage(req, res, actor, { items }))
    .listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw Error();
    const url = "http://127.0.0.1:" + address.port + "/page";
    for (const method of ["GET", "POST"]) {
      items = ["test"];
      actor = a;
      const headers = {
        "X-Agenda-Session": "session",
        "X-Agenda-Revision": "",
      };
      const read = () => fetch(url, { headers, method });
      const page = await read();
      expect(page.status).toBe(200);
      headers["X-Agenda-Revision"] = page.headers.get("X-Agenda-Revision")!;
      const hit = await read();
      expect(hit.status).toBe(method === "GET" ? 304 : 204);
      expect(await hit.text()).toBe("");
      items = ["changed"];
      expect((await read()).status).toBe(200);
      items = ["test"];
      actor = { ...a, userId: "other" };
      expect((await read()).status).toBe(200);
      actor = { ...a, sessionId: "different" };
      expect((await read()).status).toBe(403);
    }
  } finally {
    server.close();
  }
});
