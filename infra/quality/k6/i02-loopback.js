import http from "k6/http";
import { check } from "k6";
import { Counter, Trend } from "k6/metrics";

// Synthetic fixture protocol only. Never send credentials or real data.
const base = __ENV.I02_FIXTURE_ORIGIN;
if (!/^http:\/\/127\.0\.0\.1:(?:[1-9][0-9]{0,4})$/.test(base || "")) {
  throw new Error("I02_FIXTURE_ORIGIN must be http://127.0.0.1:<port>");
}
const port = Number(base.slice(base.lastIndexOf(":") + 1));
if (port > 65535) throw new Error("Invalid loopback port");

export const options = {
  scenarios: {
    synthetic_read: {
      executor: "per-vu-iterations",
      vus: 10,
      iterations: 5,
      maxDuration: "60s",
    },
  },
  summaryTrendStats: ["count", "avg", "med", "p(50)", "p(95)", "p(99)", "max"],
  maxRedirects: 0,
  discardResponseBodies: false,
};

const latency = new Trend("i02_operation_duration_ms", true);
const failures = new Counter("i02_operation_errors");

export function setup() {
  const result = http.get(base + "/__i02_fixture__/identity", {
    redirects: 0,
    timeout: "2s",
    tags: { name: "fixture_identity" },
  });
  if (result.status !== 200 || result.body !== "agenda-i02-synthetic-v1") {
    throw new Error("Missing synthetic fixture identity");
  }
}

export default function () {
  // This route is reserved for an in-process synthetic fixture. It is not an
  // authenticated product endpoint and does not accept user-supplied paths.
  const operation = "synthetic_agenda_read";
  const result = http.get(base + "/__i02_fixture__/agenda", {
    redirects: 0,
    timeout: "2s",
    tags: { name: operation, operation },
  });
  latency.add(result.timings.duration, { operation });
  const ok = check(result, {
    "synthetic agenda response": (response) =>
      response.status === 200 &&
      response.headers["Content-Type"]?.startsWith("application/json") &&
      response.body === '{"items":[],"synthetic":true}',
  });
  if (!ok) failures.add(1, { operation });
}
