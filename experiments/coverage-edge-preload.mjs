import { createRequire } from "node:module";
import { join } from "node:path";
import { after } from "node:test";
import { createEdgeCoverageCapture } from "./coverage-edge-capture.mjs";

const output = process.env.AGENDA_EDGE_COVERAGE_RAW;
if (output) {
  const capture = createEdgeCoverageCapture(output);
  const require = createRequire(join(process.cwd(), "apps/web/package.json"));
  const esbuild = require("esbuild");
  const { chromium } = require("playwright-core");
  require.cache[require.resolve("esbuild")].exports = {
    ...esbuild,
    async build(options) {
      return capture.register(
        await esbuild.build(capture.instrument(options)),
        options,
      );
    },
    buildSync(options) {
      return capture.register(
        esbuild.buildSync(capture.instrument(options)),
        options,
      );
    },
  };
  const launch = chromium.launch.bind(chromium);
  chromium.launch = async (...args) =>
    capture.wrapBrowser(await launch(...args));
  after(capture.write);
}
