import { readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const root = execSync("npm root -g", { encoding: "utf8" }).trim();
const pkg = join(root, "tla-ts");
assert.equal(
  JSON.parse(readFileSync(join(pkg, "package.json"), "utf8")).version,
  "0.0.24",
);
const { compile, check } = await import(
  pathToFileURL(join(pkg, "dist", "index.js")).href
);
const fileName = "/calendar.tla.ts";
const source = readFileSync(
  new URL("./calendar.tla.ts", import.meta.url),
  "utf8",
);
const spec = await compile({
  fileName,
  source,
  files: new Map([
    [fileName, source],
    ["/package.json", '{"type":"module"}'],
  ]),
});
const targets = ["pagination", "stale", "unauthorizedRead", "recovery"];
const base = spec.config
  .split("\n")
  .filter((line) => !targets.some((t) => line.trim() === "INVARIANT " + t))
  .join("\n");
const safety = await check({ ...spec, config: base });
assert.equal(safety.status, "success", safety.violation?.name);
console.log("Safety", safety.distinctStates);
const traces = {};
for (const target of targets) {
  const result = await check({
    ...spec,
    config: base + "\nINVARIANT " + target + "\n",
  });
  assert.equal(result.status, "invariant-violation");
  assert.equal(result.violation.name, target);
  traces[target] = result.violation.trace.map(({ action, state }) => ({
    action,
    state,
  }));
  console.log(target, traces[target].map((s) => s.action).join(" "));
}
writeFileSync(
  new URL("./traces.json", import.meta.url),
  JSON.stringify(traces, null, 2) + "\n",
);
// The runtime modules referenced by the TLA+ spec live in the compiled object.
if (process.argv[2]) {
  writeFileSync(join(process.argv[2], spec.name + ".tla"), spec.source);
  writeFileSync(join(process.argv[2], spec.name + ".cfg"), base);
}
