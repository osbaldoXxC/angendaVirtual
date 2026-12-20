import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { after } from "node:test";
import {
  createCoverageSnapshot,
  verifyCoverageSnapshot,
} from "./coverage-source-snapshot.mjs";

const output = process.env.AGENDA_EDGE_COVERAGE_RAW;
if (output) collect(output);

function collect(directory) {
  const root = process.cwd();
  const snapshot = createCoverageSnapshot(root);
  const require = createRequire(join(root, "apps/web/package.json"));
  const esbuild = require("esbuild");
  const { chromium } = require("playwright-core");
  const bundles = new Map();
  const captured = new Map();
  const sourceMapPattern =
    /\n\/\/# sourceMappingURL=data:application\/json;base64,([A-Za-z0-9+/=]+)\s*$/;
  function register(result, options) {
    const base = options.absWorkingDir ?? root;
    for (const file of result.outputFiles ?? []) {
      const match = sourceMapPattern.exec(file.text);
      if (!match) continue;
      bundles.set(file.text, {
        code: file.text,
        sourceMap: JSON.parse(Buffer.from(match[1], "base64").toString("utf8")),
        directory: options.outfile
          ? dirname(resolve(base, options.outfile))
          : base,
      });
    }
    return result;
  }

  const instrument = (options) =>
    options.platform === "browser" && options.write === false
      ? { ...options, sourcemap: "inline", sourcesContent: true }
      : options;
  require.cache[require.resolve("esbuild")].exports = {
    ...esbuild,
    async build(options) {
      return register(await esbuild.build(instrument(options)), options);
    },
    buildSync(options) {
      return register(esbuild.buildSync(instrument(options)), options);
    },
  };

  let pagesStarted = 0;
  let pagesCaptured = 0;
  const launch = chromium.launch.bind(chromium);
  chromium.launch = async (...args) => {
    const browser = await launch(...args);
    const newPage = browser.newPage.bind(browser);
    const close = browser.close.bind(browser);
    const pending = new Map();
    browser.newPage = async (...options) => {
      const page = await newPage(...options);
      pagesStarted++;
      await page.coverage.startJSCoverage({
        reportAnonymousScripts: true,
        resetOnNavigation: false,
      });
      const capture = async () => {
        if (!pending.delete(page)) return;
        let count = 0;
        for (const coverage of await page.coverage.stopJSCoverage()) {
          const bundle = bundles.get(coverage.source);
          if (!bundle) continue;
          count++;
          const id = createHash("sha256").update(bundle.code).digest("hex");
          const record = captured.get(id) ?? { ...bundle, id, samples: [] };
          record.samples.push(coverage.functions);
          captured.set(id, record);
        }
        if (!count) throw new Error("Edge page did not execute a known bundle");
        pagesCaptured++;
      };
      pending.set(page, capture);
      const closePage = page.close.bind(page);
      page.close = async (...closeOptions) => {
        try {
          await capture();
        } finally {
          await closePage(...closeOptions);
        }
      };
      return page;
    };
    browser.close = async (...options) => {
      try {
        for (const capture of pending.values()) await capture();
      } finally {
        await close(...options);
      }
    };
    return browser;
  };

  after(() => {
    if (!pagesStarted) return;
    if (pagesCaptured !== pagesStarted || captured.size < 1)
      throw new Error("Edge coverage did not capture every E2E page");
    verifyCoverageSnapshot(snapshot);
    writeFileSync(
      join(directory, `edge-${process.pid}.json`),
      JSON.stringify({
        snapshot,
        pages: pagesCaptured,
        bundles: [...captured.values()],
      }),
      { flag: "wx" },
    );
  });
}
