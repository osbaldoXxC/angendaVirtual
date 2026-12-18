// Optional, local Edge measurements for the W01 JavaScript and TypeScript scope.
// Run W01_COVERAGE=1 node --test apps/web/tests/calendar-navigation.test.cjs
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { createRequire } = require("node:module");
const { join, resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const { after } = require("node:test");

const scope = [
  "AgendaApp.tsx",
  "AppointmentEditor.tsx",
  "CalendarViews.tsx",
  "editor-messages.ts",
  "main.tsx",
  "SessionManager.tsx",
  "session-messages.ts",
];

module.exports = function measure(bundle) {
  const script = bundle.outputFiles.find((file) => file.path.endsWith(".js"));
  const code = script.text;
  const sourceMap = JSON.parse(
    bundle.outputFiles.find((file) => file.path.endsWith(".map")).text,
  );
  const scripts = [];
  let started = 0;
  after(async () => {
    assert.ok(started);
    assert.equal(scripts.length, started);
    // Reuse the versions in the project's locked V8 provider.
    const provider = createRequire(require.resolve("@vitest/coverage-v8"));
    const { mergeScriptCovs } = provider("@bcoe/v8-coverage");
    const { createCoverageMap } = provider("@vitest/istanbul-lib-coverage");
    const { convert } = provider("ast-v8-to-istanbul");
    const { parseAstAsync } = await import("vitest/node");
    const coverage = mergeScriptCovs(scripts);
    const mapped = await convert({
      code,
      sourceMap,
      coverage,
      ast: await parseAstAsync(code),
    });
    const map = createCoverageMap({});
    function print(name, summary) {
      console.log(
        name,
        ...["lines", "functions", "branches", "statements"].map((metric) => {
          const { covered, total, pct } = summary[metric];
          if (!total) return metric + " n/a";
          return metric + " " + covered + "/" + total + " (" + pct + "%)";
        }),
      );
    }
    for (const name of scope) {
      const file = join(__dirname, "../src", name);
      const indices = sourceMap.sources.flatMap((source, index) =>
        resolve(__dirname, "..", source) === file ? [index] : [],
      );
      assert.equal(indices.length, 1, name);
      assert.equal(
        sourceMap.sourcesContent[indices[0]],
        readFileSync(file, "utf8"),
      );
      const matches = Object.entries(mapped).filter(
        ([key]) => resolve(key) === file,
      );
      assert.equal(matches.length, 1, name);
      const result = matches[0][1];
      map.addFileCoverage(result);
      const fc = map.fileCoverageFor(result.path);
      assert.ok(fc.toSummary().lines.total > 0);
      print(name, fc.toSummary());
      console.log("Uncovered:", fc.getUncoveredLines().join(","));
    }
    assert.equal(map.files().length, scope.length);
    print("W01", map.getCoverageSummary());
  });

  return async (page) => {
    started++;
    await page.coverage.startJSCoverage({ reportAnonymousScripts: true });
    await page.addScriptTag({ content: code });
    return async () => {
      const entries = (await page.coverage.stopJSCoverage()).filter(
        (entry) => entry.source === code,
      );
      assert.equal(entries.length, 1);
      const { scriptId, functions } = entries[0];
      scripts.push({
        scriptId,
        functions,
        url: pathToFileURL(script.path).href,
      });
    };
  };
};
