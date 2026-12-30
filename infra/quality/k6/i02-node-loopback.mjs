import assert from "node:assert/strict";
import { setTimeout } from "node:timers/promises";
const origin = "http://127.0.0.1:18767";
const fixture = origin + "/__i02_api__/";
let identity;
for (let attempt = 0; attempt < 180; attempt++) {
  try {
    const response = await fetch(fixture + "identity", {
      redirect: "error",
      signal: AbortSignal.timeout(1500),
    });
    if (response.ok) {
      identity = await response.text();
      break;
    }
  } catch {}
  await setTimeout(250);
}
assert.equal(identity, "agenda-i02-api-synthetic-v2");
const operations = ["list", "mine", "search", "tolerant"];
const stats = Object.fromEntries(operations.map((name) => [name, []]));
await Promise.all(
  Array.from({ length: 10 }, async (_, index) => {
    const vu = index + 1;
    for (let run = 0; run < 5; run++)
      for (const op of operations) {
        const start = performance.now();
        const response = await fetch(fixture + vu + "/" + op, {
          redirect: "error",
          signal: AbortSignal.timeout(15000),
        });
        assert.equal(response.status, 200, op);
        assert.deepEqual(await response.json(), {
          synthetic: true,
          operation: op,
          vu,
        });
        stats[op].push(performance.now() - start);
      }
  }),
);
const quantile = (sorted, fraction) => {
  const rank = (sorted.length - 1) * fraction;
  return +(
    sorted[Math.floor(rank)] +
    (sorted[Math.ceil(rank)] - sorted[Math.floor(rank)]) * (rank % 1)
  ).toFixed(3);
};
for (const [operation, samples] of Object.entries(stats)) {
  assert.equal(samples.length, 50, operation);
  samples.sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      operation,
      checks: samples.length,
      errors: 0,
      p50: quantile(samples, 0.5),
      p95: quantile(samples, 0.95),
      p99: quantile(samples, 0.99),
    }),
  );
}
console.log("I02_BACKEND_LOOPBACK_PASS 200");
