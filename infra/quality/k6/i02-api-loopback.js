import http from "k6/http";
import { check } from "k6";
import { Counter, Trend } from "k6/metrics";

const base = __ENV.I02_FIXTURE_ORIGIN;
if (
  !/^http:\/\/127\.0\.0\.1:(?:[1-9][0-9]{0,4})$/.test(base || "") ||
  Number(base.split(":").pop()) > 65535
)
  throw new Error("A literal loopback fixture origin is required");
export const options = {
  scenarios: {
    synthetic_api: {
      executor: "per-vu-iterations",
      vus: 10,
      iterations: 5,
      maxDuration: "60s",
    },
  },
  summaryTrendStats: ["count", "avg", "med", "p(50)", "p(95)", "p(99)", "max"],
  maxRedirects: 0,
  thresholds: { checks: ["rate==1"] },
};
const latency = new Trend("i02_api_operation_duration_ms", true);
const failures = new Counter("i02_api_operation_errors");
export function setup() {
  const response = http.get(base + "/__i02_api__/identity", {
    redirects: 0,
    timeout: "2s",
  });
  if (
    response.status !== 200 ||
    response.body !== "agenda-i02-api-synthetic-v2"
  )
    throw new Error("Missing API laboratory identity");
}
export default function () {
  for (const operation of ["list", "mine", "search", "tolerant"]) {
    const result = http.get(`${base}/__i02_api__/${__VU}/${operation}`, {
      redirects: 0,
      timeout: "8s",
      tags: { name: operation, operation },
    });
    latency.add(result.timings.duration, { operation });
    const valid = check(
      result,
      {
        "authorized synthetic owner": (r) => {
          try {
            const body = r.json();
            return (
              r.status === 200 &&
              body.synthetic === true &&
              body.operation === operation &&
              body.vu === __VU
            );
          } catch {
            return false;
          }
        },
      },
      { operation },
    );
    if (!valid) failures.add(1, { operation });
  }
}
