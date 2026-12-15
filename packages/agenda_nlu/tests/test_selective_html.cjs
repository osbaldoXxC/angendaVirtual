const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const htmlPath = path.resolve(__dirname, "../src/agenda_nlu/selective.html");
const fixture = {
  version: "fixture",
  purpose: "fixture",
  partition: "fixture",
  catalog: {
    intents: { CREATE_EVENT: { description: "Crear cita" } },
    entities: { EVENT_TITLE: { description: "Título" } },
  },
  rows: [
    {
      id: "fake-1",
      text: "Cita 😀 jardín",
      sha: "test-hash-1",
      reasons: [],
      scenario: "ficticio",
      group: "g1",
      blind: false,
      split_required: false,
      draft: { intents: ["CREATE_EVENT"], entities: [], flags: [] },
    },
    {
      id: "fake-2",
      text: "Frase de evaluación ficticia",
      sha: "test-hash-2",
      reasons: ["blind"],
      scenario: "ficticio",
      group: "g2",
      blind: true,
      split_required: false,
    },
  ],
};

test("selective review renders local dummy fixture, marks Unicode and switches blind view", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const html = fs
      .readFileSync(htmlPath, "utf8")
      .replace("__OWNER__", "00".repeat(32))
      .replace("__DATA__", JSON.stringify(fixture));
    await page.setContent(html);
    assert.equal(await page.locator("#ref").textContent(), "fake-1");
    assert.equal(await page.locator("#release").isDisabled(), true);
    await page.locator("#label").selectOption("EVENT_TITLE");
    await page.evaluate(() => {
      const node = document.querySelector("#phrase").firstChild;
      const range = document.createRange();
      range.setStart(node, 8);
      range.setEnd(node, 14);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
    });
    await page.locator("#mark").click();
    assert.match(
      await page.locator("#entities").innerText(),
      /jardín.*\[7, 13\)/,
    );
    await page.locator("#save").click();
    assert.match(await page.locator("#notice").innerText(), /memoria/);
    assert.equal(await page.locator("#release").isEnabled(), true);
    await page.locator("#blind").click();
    assert.equal(await page.locator("#ref").textContent(), "fake-2");
    assert.match(
      await page.locator("#source").innerText(),
      /Sin predicciones visibles/,
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
