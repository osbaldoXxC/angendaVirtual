const { test } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const { buildSync } = require("esbuild");
const { join } = require("node:path");
const script = buildSync({
  entryPoints: [join(__dirname, "../src/agenda-cache.ts")],
  write: false,
  bundle: true,
  format: "iife",
  globalName: "calendar",
}).outputFiles[0].text;
test("encrypted owned pages survive F5, require fresh authorization and fail closed across accounts", async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage();
    const origin = "https://cache-fixture.test";
    await page.route(origin + "/**", (r) =>
      r.fulfill({ contentType: "text/html", body: "<main></main>" }),
    );
    await page.addInitScript({
      content: script + ";window.calendar=calendar;",
    });
    await page.goto(origin);
    const unlock = async (session = "one") =>
      page.evaluate(async (s) => {
        await calendar.unlockCalendar(
          s,
          btoa((s === "one" ? "x" : "y").repeat(32)),
        );
        window.readPage = (run) =>
          calendar.calendarRead(
            "/api/v1/appointments/list",
            { limit: 25 },
            run,
          );
        window.revision = { "X-Agenda-Revision": "a".repeat(64) };
        window.rows = () =>
          new Promise((resolve) => {
            const open = indexedDB.open("agenda-private-pages");
            open.onsuccess = () => {
              const q = open.result
                .transaction("pages")
                .objectStore("pages")
                .getAll();
              q.onsuccess = () => {
                open.result.close();
                resolve(q.result);
              };
            };
          });
      }, session);
    await unlock();
    await page.evaluate(async () => {
      await readPage(async () =>
        Response.json(
          { items: [{ title: "Private meeting" }] },
          { headers: revision },
        ),
      );
    });
    await page.waitForFunction(async () => (await rows()).length === 1);
    assert.equal(
      await page.evaluate(async () => {
        const [row] = await rows();
        return (
          row.payload instanceof ArrayBuffer &&
          !new TextDecoder().decode(row.payload).includes("Private meeting") &&
          !JSON.stringify(row).includes("Private meeting")
        );
      }),
      true,
    );
    await page.reload();
    await unlock();
    const check = await page.evaluate(async () => {
      let headers;
      const gate = Promise.withResolvers();
      let released = false;
      const task = readPage((h) => {
        headers = h;
        return gate.promise;
      }).then((r) => {
        released = true;
        return r.json();
      });
      while (!headers) await new Promise((r) => setTimeout(r, 5));
      const before = released;
      gate.resolve(new Response(null, { status: 204, headers: revision }));
      return { before, headers, data: await task };
    });
    assert.equal(check.before, false);
    assert.equal(check.headers["X-Agenda-Revision"], "a".repeat(64));
    assert.equal(check.data.items[0].title, "Private meeting");
    await unlock("two");
    assert.deepEqual(
      await page.evaluate(async () => {
        let seen;
        const result = await readPage(async (h) => {
          seen = h;
          return new Response(null, { status: 403 });
        });
        return [seen, result.status];
      }),
      [{ "X-Agenda-Session": "two" }, 403],
    );
    await page.waitForFunction(async () => (await rows()).length === 0);
  } finally {
    await browser.close();
  }
});
