import assert from "node:assert/strict";
import { test } from "node:test";
import { createRevalidatedCache } from "../packages/shared/src/revalidated-cache.mjs";

const scope = { sessionId: "s1", actorId: "a1", ownerId: "o1", representation: "calendar", parameters: "range" };
const ok = (body = { value: 1 }, etag = '"v1"') => ({ status: 200, etag, body });
const cache = (request) => createRevalidatedCache({ request, maxEntries: 8 });

test("200 then authorized 304 revalidates online and isolates copies", async () => {
  const tags = [];
  const c = cache(async ({ etag }) => { tags.push(etag); return etag ? { status: 304, etag } : ok(); });
  const first = await c.read(scope); first.value = 99;
  assert.deepEqual(await c.read(scope), { value: 1 });
  assert.deepEqual(tags, [undefined, '"v1"']);
});

test("revocation and unverifiable responses remove the affected snapshot", async () => {
  for (const failure of [{ status: 403 }, { status: 404 }, { status: 401 }, { status: 304, etag: '"wrong"' }, { status: 200, body: {} }]) {
    const tags = []; let calls = 0;
    const c = cache(async ({ etag }) => { tags.push(etag); return ++calls === 1 ? ok() : calls === 2 ? failure : ok(); });
    await c.read(scope); await assert.rejects(c.read(scope)); await c.read(scope);
    assert.equal(tags[2], undefined);
  }
});

test("network failure never returns stale data", async () => {
  let calls = 0;
  const c = cache(async () => { if (++calls === 1) return ok(); throw new Error("offline"); });
  await c.read(scope); await assert.rejects(c.read(scope), /offline/);
});

test("304 without snapshot retries without a condition and fails closed on repetition", async () => {
  const tags = [];
  const c = cache(async ({ etag }) => { tags.push(etag); return tags.length === 1 ? { status: 304, etag: '"v1"' } : ok(); });
  assert.deepEqual(await c.read(scope), { value: 1 }); assert.deepEqual(tags, [undefined, undefined]);
  const bad = cache(async () => ({ status: 304, etag: '"v1"' }));
  await assert.rejects(bad.read(scope));
});

test("scope dimensions isolate snapshots and revocation does not purge another owner", async () => {
  const tags = [];
  const c = cache(async ({ scope: s, etag }) => { tags.push([s.ownerId, etag]); return etag ? { status: 304, etag } : ok({ owner: s.ownerId }); });
  for (const field of Object.keys(scope)) { await c.read(scope); await c.read({ ...scope, [field]: `${scope[field]}-other` }); assert.equal(tags.at(-1)[1], undefined); }
  const other = { ...scope, ownerId: "o2" }; await c.read(other); c.invalidate(scope); await c.read(other); assert.equal(tags.at(-1)[1], '"v1"');
});

test("session reset discards late responses even if transport ignores abort", async () => {
  let resolve; let calls = 0;
  const c = cache(() => ++calls === 1 ? new Promise((r) => { resolve = r; }) : Promise.resolve(ok({ value: 2 })));
  const pending = c.read(scope); c.clear(); await c.read({ ...scope, sessionId: "s2" }); resolve(ok());
  await assert.rejects(pending, /context changed/);
});

test("superseded response cannot replace the newer snapshot", async () => {
  let resolve; let calls = 0;
  const c = cache(() => ++calls === 1 ? new Promise((r) => { resolve = r; }) : Promise.resolve(ok({ value: 2 }, '"v2"')));
  const old = c.read(scope); await c.read(scope); resolve(ok()); await assert.rejects(old, /context changed/);
});

test("changed revision returns the new 200 representation", async () => {
  let calls = 0;
  const c = cache(async ({ etag }) => ++calls === 1 ? ok() : (assert.equal(etag, '"v1"'), ok({ value: 2 }, '"v2"')));
  await c.read(scope); assert.deepEqual(await c.read(scope), { value: 2 });
});

test("invalidation rejects an in-flight response and clears its tag", async () => {
  let resolve; let calls = 0; const tags = [];
  const c = cache(({ etag }) => { tags.push(etag); calls++; return calls === 2 ? new Promise((r) => { resolve = r; }) : Promise.resolve(ok()); });
  await c.read(scope); const pending = c.read(scope); c.invalidate(scope); resolve({ status: 304, etag: '"v1"' });
  await assert.rejects(pending, /context changed/); await c.read(scope); assert.equal(tags.at(-1), undefined);
});
