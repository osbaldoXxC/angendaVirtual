import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { get } from "node:https";
import { setTimeout } from "node:timers/promises";

const [, , address, certificate, directAddress] = process.argv;
const origin = new URL(address);
const backendOrigin = new URL(directAddress);
for (const target of [origin, backendOrigin]) {
  assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.protocol, "https:");
}
const ca = readFileSync(certificate);

function request(path, headers = {}, base = origin) {
  return new Promise((resolve, reject) => {
    const req = get(new URL(path, base), { ca, headers }, (response) => {
      response.setEncoding("utf8");
      let body = "";
      response.on("data", (chunk) => (body += chunk));
      response.on("end", () =>
        resolve({
          status: response.statusCode,
          headers: response.headers,
          body,
        }),
      );
      response.on("error", reject);
    });
    req.setTimeout(1500, () =>
      req.destroy(new Error("HTTPS request timed out")),
    );
    req.on("error", reject);
  });
}

let page;
for (let attempt = 0; attempt < 30; attempt++) {
  try {
    page = await request("/");
    if (page.status === 200) break;
  } catch {
    // Server is still starting.
  }
  await setTimeout(500);
}
assert.equal(page?.status, 200);
assert.match(page.body, /<title>Agenda<\/title>/);
const asset = page.body.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
assert.ok(asset);
const bundle = await request(asset);
assert.equal(bundle.status, 200);
assert.match(bundle.headers["content-type"], /javascript/);
assert.ok(bundle.body.length > 0);
let backend;
for (let attempt = 0; attempt < 30; attempt++) {
  try {
    backend = await request("/api/v1/auth/sessions", {}, backendOrigin);
    break;
  } catch (error) {
    if (attempt === 29) throw error;
  }
  await setTimeout(500);
}
assert.equal(backend?.status, 401);
const auth = await request("/api/v1/auth/sessions", {
  "Sec-Fetch-Site": "same-origin",
});
assert.equal(auth.status, 401);
assert.equal(auth.headers["cache-control"], "no-store");
assert.equal(auth.headers["set-cookie"], undefined);
const crossOrigin = await request("/api/v1/auth/sessions", {
  Origin: "https://outside.invalid",
});
assert.equal(crossOrigin.status, 403);
assert.equal(crossOrigin.headers["cache-control"], "no-store");
console.log(
  "T029_STAGING_LOCAL_PASS web=200 asset=200 unauthenticated=401 other_origin=403",
);
