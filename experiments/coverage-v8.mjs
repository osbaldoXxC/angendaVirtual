import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { collectCoverageReport } from "./coverage-collect.mjs";

const root = process.cwd();
const report = await collectCoverageReport(root, "v8", (directory) => {
  const result = spawnSync(
    process.execPath,
    [
      resolve(root, "node_modules/vitest/vitest.mjs"),
      "run",
      "--config",
      "vitest.full-coverage.config.mjs",
      "--coverage",
      "--maxWorkers=1",
      `--coverage.reportsDirectory=${directory}`,
    ],
    { cwd: root, stdio: "inherit" },
  );
  if (result.error || result.status !== 0)
    throw new Error("Coverage measurement failed; no verified report produced");
});
mkdirSync(resolve(root, "coverage"), { recursive: true });
writeFileSync(
  resolve(root, "coverage/verified-v8.json"),
  JSON.stringify(report),
);
process.stdout.write(
  `Verified V8 report: ${Object.keys(report.sourceDigests).length} sources at ${report.revision}\n`,
);
