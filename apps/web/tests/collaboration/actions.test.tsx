import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium, type Browser } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));
const origin = "https://collaboration-fixture.test";
let browser: Browser;
let bundle: string;

beforeAll(async () => {
  const result = await build({
    absWorkingDir: root,
    bundle: true,
    write: false,
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    stdin: {
      resolveDir: root,
      loader: "tsx",
      contents: `
        import { createRoot } from "react-dom/client";
        import { SharedAcknowledge } from "./src/SharedAcknowledge";
        import { AppointmentSearch } from "./src/AppointmentSearch";
        import { ReminderPreferences } from "./src/ReminderPreferences";
        const set = (key, value) => { document.body.dataset[key] = String(value); };
        createRoot(document.getElementById("root")).render(<>
          <SharedAcknowledge locale="en-US" assignmentId="assignment-fixture" revision={7}
            onUnauthorized={() => set("unauthorized", true)}
            onScopeLost={() => set("scopeLost", true)}
            onPendingChange={(value) => set("pending", value)}
            onAcknowledged={() => set("acknowledged", true)} />
          <ReminderPreferences locale="en-US" onUnauthorized={() => set("unauthorized", true)} />
          <AppointmentSearch locale="en-US" openDisabled={false}
            onUnauthorized={() => set("unauthorized", true)}
            onOpenTimed={(id) => set("opened", id)} />
        </>);
      `,
    },
  });
  bundle = result.outputFiles[0]!.text;
  browser = await chromium.launch({ channel: "msedge", headless: true });
}, 20_000);

afterAll(async () => {
  await browser?.close();
}, 25_000);

it("retries an unconfirmed acknowledgment with the same revision and drops revoked scope", async () => {
  const page = await browser.newPage();
  const calls: unknown[] = [];
  try {
    await page.route(origin + "/**", async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<div id="root"></div><script src="/fixture.js"></script>',
        });
      if (path === "/fixture.js")
        return route.fulfill({ contentType: "text/javascript", body: bundle });
      if (path === "/api/v1/assignments/assignment-fixture/acknowledge") {
        calls.push(request.postDataJSON());
        return route.fulfill({ status: calls.length === 1 ? 503 : 409 });
      }
      return route.fulfill({ status: 404 });
    });
    await page.goto(origin);
    await page
      .getByRole("button", { name: "Acknowledge assignment" })
      .press("Enter");
    await page
      .getByRole("button", { name: "Confirm acknowledgment" })
      .press("Enter");
    await page
      .getByText("Acknowledgment unconfirmed or unavailable. Retry.")
      .waitFor();
    expect(await page.locator("body").getAttribute("data-pending")).toBe(
      "true",
    );
    await page
      .getByRole("button", { name: "Retry the same acknowledgment" })
      .press("Enter");
    await page.locator('body[data-scope-lost="true"]').waitFor();
    expect(await page.locator("body").getAttribute("data-pending")).toBe(
      "false",
    );
    expect(
      await page.locator("body").getAttribute("data-acknowledged"),
    ).toBeNull();
    expect(calls).toEqual([{ revision: 7 }, { revision: 7 }]);
  } finally {
    await page.close();
  }
}, 25_000);

it("requires reloading preferences after an uncertain write", async () => {
  const page = await browser.newPage();
  const writes: unknown[] = [];
  try {
    await page.route(origin + "/**", async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<div id="root"></div><script src="/fixture.js"></script>',
        });
      if (path === "/fixture.js")
        return route.fulfill({ contentType: "text/javascript", body: bundle });
      if (path === "/api/v1/reminder-preferences/")
        return route.fulfill({ json: { offsetsMs: [60000] } });
      if (path === "/api/v1/reminder-preferences/update") {
        writes.push(request.postDataJSON());
        return route.fulfill({ status: 503 });
      }
      return route.fulfill({ status: 404 });
    });
    await page.goto(origin);
    await page.getByRole("button", { name: "Load preferences" }).press("Enter");
    const input = page.getByLabel("Offsets in milliseconds");
    await input.fill("120000");
    await page.getByRole("button", { name: "Save preferences" }).press("Enter");
    await page
      .getByText(
        "Service unavailable or result uncertain. Reload the preferences.",
      )
      .waitFor();
    expect(await input.count()).toBe(0);
    expect(
      await page.getByRole("button", { name: "Save preferences" }).count(),
    ).toBe(0);
    await page.getByRole("button", { name: "Load preferences" }).press("Enter");
    expect(await input.inputValue()).toBe("60000");
    expect(writes).toEqual([{ offsetsMs: [120000] }]);
  } finally {
    await page.close();
  }
}, 25_000);

it("clears previously loaded search results when the next page is no longer authorized", async () => {
  const page = await browser.newPage();
  const requests: unknown[] = [];
  try {
    await page.route(origin + "/**", async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<div id="root"></div><script src="/fixture.js"></script>',
        });
      if (path === "/fixture.js")
        return route.fulfill({ contentType: "text/javascript", body: bundle });
      if (path === "/api/v1/appointment-search/") {
        requests.push(request.postDataJSON());
        if (requests.length > 1) return route.fulfill({ status: 404 });
        return route.fulfill({
          json: {
            items: [
              {
                id: "fixture",
                title: "Formerly authorized meeting",
                type: "TIMED",
                startsAt: "2026-12-23T12:00:00.000Z",
                version: 2,
              },
            ],
            nextCursor: "next",
          },
        });
      }
      return route.fulfill({ status: 404 });
    });
    await page.goto(origin);
    await page.getByLabel("Text", { exact: true }).fill("meeting");
    await page
      .getByRole("button", { name: "Search", exact: true })
      .press("Enter");
    const previous = page.getByRole("button", {
      name: "Formerly authorized meeting",
    });
    await previous.waitFor();
    const more = page.getByRole("button", { name: "Load more", exact: true });
    await more.press("Enter");
    await page
      .getByText("This search is no longer available. Search again.")
      .waitFor();
    expect(await previous.count()).toBe(0);
    expect(await more.count()).toBe(0);
    expect(requests).toEqual([
      { type: "TIMED", text: "meeting" },
      { type: "TIMED", text: "meeting", cursor: "next" },
    ]);
  } finally {
    await page.close();
  }
}, 25_000);
