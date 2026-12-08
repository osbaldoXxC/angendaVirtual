import assert from "node:assert/strict";
import { test } from "node:test";
import { cacheScopeKey } from "../apps/backend/src/cache-scope-key.ts";

const scope = {
  sessionId: "session-a",
  actorId: "actor-a",
  ownerId: "owner-a",
  representation: "calendar",
  parameters: "range-a",
  revision: "revision-a",
};

test("the same complete scope has a stable, opaque partition key", () => {
  const key = cacheScopeKey(scope);
  assert.match(key, /^a07:scope:v1:[a-f0-9]{64}$/);
  assert.equal(key, cacheScopeKey({ ...scope }));
  assert.ok(!key.includes(scope.ownerId));
});

test("each scope dimension partitions the key", () => {
  const original = cacheScopeKey(scope);
  for (const field of Object.keys(scope)) {
    assert.notEqual(cacheScopeKey({ ...scope, [field]: `${scope[field]}-other` }), original);
  }
});

test("tuple encoding prevents delimiter ambiguity", () => {
  assert.notEqual(
    cacheScopeKey({ ...scope, actorId: "a:b", ownerId: "c" }),
    cacheScopeKey({ ...scope, actorId: "a", ownerId: "b:c" }),
  );
});

test("missing, empty or non-string scope values are rejected", () => {
  for (const field of Object.keys(scope)) {
    for (const value of ["", null, undefined, 1]) {
      assert.throws(() => cacheScopeKey({ ...scope, [field]: value }), TypeError);
    }
  }
});
