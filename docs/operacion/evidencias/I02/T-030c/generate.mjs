import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = join(
  execSync("npm root -g", { encoding: "utf8" }).trim(),
  "tla-ts",
);
assert.equal(
  JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version,
  "0.0.24",
);
const { compile, check } = await import(
  pathToFileURL(join(root, "dist/index.js")).href
);
const model = process.argv[2];
assert.match(model, /^[a-z]+$/);
const fileName = "/" + model + ".tla.ts";
const source = readFileSync(new URL("." + fileName, import.meta.url), "utf8");
const spec = await compile({
  fileName,
  source,
  files: new Map([
    [fileName, source],
    ["/package.json", '{"type":"module"}'],
  ]),
});
const targets = [...source.matchAll(/export const reach(\w+)\s*=/g)].map(
  (m) => m[1],
);
assert.ok(targets.length);
const config = spec.config
  .split("\n")
  .filter((line) => !line.trim().startsWith("INVARIANT reach"))
  .join("\n");
assert.match(config, /INVARIANT /);
const safety = await check({ ...spec, config });
assert.equal(safety.status, "success", safety.violation?.name);
const traces = {};
for (const target of targets) {
  const name = "reach" + target;
  const { status, violation } = await check({
    ...spec,
    config: config + "\nINVARIANT " + name + "\n",
  });
  assert.equal(status, "invariant-violation", name);
  assert.equal(violation.name, name);
  traces[target] = violation.trace
    .slice(1)
    .map(({ action, state }) => [action, state.phase]);
}
console.log(
  model,
  safety.distinctStates,
  "states",
  targets.length,
  "witnesses",
);
writeFileSync(
  new URL("./" + model + ".json", import.meta.url),
  JSON.stringify(traces, null, 2) + "\n",
);
if (process.argv[3]) {
  writeFileSync(join(process.argv[3], spec.name + ".tla"), spec.source);
  writeFileSync(join(process.argv[3], spec.name + ".cfg"), config);
}
