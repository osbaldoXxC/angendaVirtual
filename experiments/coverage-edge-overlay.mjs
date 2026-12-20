import { readFileSync } from "node:fs";
import { overlayEdgeCoverage } from "./coverage-aggregate.mjs";

const [, , vitestInput, edgeInput, ...extra] = process.argv;
if (!vitestInput || !edgeInput || extra.length)
  throw new Error("Usage: coverage-edge-overlay.mjs <vitest.json> <edge.json>");

const vitest = JSON.parse(readFileSync(vitestInput, "utf8"));
const edge = JSON.parse(readFileSync(edgeInput, "utf8"));
console.log(JSON.stringify(overlayEdgeCoverage(vitest, edge), null, 2));
