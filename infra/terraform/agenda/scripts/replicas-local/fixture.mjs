// Only for the isolated Compose experiment. Not a production proxy.
import { createServer } from "node:http";
import { existsSync, writeFileSync, rmSync } from "node:fs";
import assert from "node:assert/strict";

const mode = process.argv[2];
const apis = ["api-a", "api-b"];
const path = "/tmp/drained";
const local = "127.0.0.1";
const request = (host, route) =>
  fetch("http://" + host + ":8080" + route, {
    signal: AbortSignal.timeout(1200),
    redirect: "error",
  });
const ready = (host) =>
  request(host, "/ready").then(
    (r) => r.ok,
    () => false,
  );

if (mode === "probe") {
  process.exitCode = (await ready(local)) ? 0 : 1;
} else if (mode === "drain" || mode === "crash") {
  writeFileSync(mode === "drain" ? path : "/tmp/crash", "1");
} else if (mode === "resume") {
  rmSync(path, { force: true });
} else if (mode === "sample") {
  const counts = { "api-a": 0, "api-b": 0, unavailable: 0 };
  for (let n = 0; n < 20; n++) {
    const response = await request(local, "/sample");
    const name = await response.text();
    assert.equal(response.status, name === "unavailable" ? 503 : 200);
    assert(Object.hasOwn(counts, name));
    counts[name]++;
  }
  console.log(JSON.stringify(counts));
  assert.deepEqual(Object.values(counts), process.argv.slice(3).map(Number));
} else if (apis.includes(mode)) {
  setInterval(() => {
    if (existsSync("/tmp/crash")) {
      rmSync("/tmp/crash");
      process.exit(17);
    }
  }, 100);
  createServer((req, res) => {
    if (existsSync(path)) return res.writeHead(503).end("unavailable");
    if (req.url === "/ready") return res.writeHead(204).end();
    if (req.url !== "/sample" || req.method !== "GET")
      return res.writeHead(404).end();
    res.end(mode);
  }).listen(8080);
} else if (mode === "gateway") {
  let next = 0;
  createServer(async (req, res) => {
    if (req.url === "/ready") return res.writeHead(204).end();
    if (req.url !== "/sample" || req.method !== "GET")
      return res.writeHead(404).end();
    const active = await Promise.all(apis.map(ready));
    const targets = apis.filter((_, i) => active[i]);
    if (targets.length) {
      const target = targets[next++ % targets.length];
      try {
        const response = await request(target, "/sample");
        if (response.ok && (await response.text()) === target)
          return res.end(target);
      } catch {
        /* Do not replay the request. */
      }
    }
    res.writeHead(503).end("unavailable");
  }).listen(8080, local);
} else throw new Error("Unknown fixture command");
