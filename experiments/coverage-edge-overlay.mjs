import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createCoverageSnapshot } from "./coverage-source-snapshot.mjs";
import { overlayEdgeCoverage } from "./coverage-aggregate.mjs";

const inputs = process.argv.slice(2);
const resolveEnds = inputs.at(-1) === "--source-lines";
if (resolveEnds) inputs.pop();
const [vitestInput, edgeInput, istanbulInput, ...extra] = inputs;
if (!vitestInput || !edgeInput || extra.length)
  throw new Error(
    "Usage: coverage-edge-overlay.mjs <vitest.json> <edge.json> [istanbul.json] [--source-lines]",
  );

const vitest = JSON.parse(readFileSync(vitestInput, "utf8"));
const edge = JSON.parse(readFileSync(edgeInput, "utf8"));
const istanbul = istanbulInput
  ? JSON.parse(readFileSync(istanbulInput, "utf8"))
  : undefined;
const snapshot = resolveEnds
  ? createCoverageSnapshot(process.cwd())
  : undefined;
function readSource(source) {
  if (!Object.hasOwn(snapshot.sourceDigests, source))
    throw new Error("Unknown application source: " + source);
  return readFileSync(join(snapshot.root, source));
}
console.log(
  JSON.stringify(
    overlayEdgeCoverage(
      vitest,
      edge,
      istanbul,
      resolveEnds ? readSource : undefined,
    ),
    null,
    2,
  ),
);
