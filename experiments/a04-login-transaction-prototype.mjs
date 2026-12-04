// Isolated synthetic experiment only: this is not authentication or application code.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import {
  digestLoginCode,
  generateLoginCode,
  verifyLoginCode,
} from "../apps/backend/src/login-code.ts";

const requireBackend = createRequire(resolve("apps/backend/package.json"));
const { Pool } = requireBackend("pg");
if (
  process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1" ||
  new URL(process.env.DATABASE_URL).hostname !== "127.0.0.1" ||
  new URL(process.env.DATABASE_URL).pathname !== "/agenda_test"
)
  throw new Error("Isolated synthetic DB required");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const key = Buffer.alloc(32, 0x5a);
const actor = randomUUID(),
  context = randomUUID();
async function create(attempts = 0, expired = false) {
  const id = randomUUID();
  const code = generateLoginCode();
  const digest = digestLoginCode(id, code, key);
  await pool.query(
    `INSERT INTO login_fixture(id,actor,context,code_digest,attempts,expires_at) VALUES($1,$2,$3,$4,$5,clock_timestamp()+($6::int * interval '1 second'))`,
    [id, actor, context, digest, attempts, expired ? -1 : 600],
  );
  return { id, code };
}
function wrongCode(code) {
  return code === "22222222" ? "33333333" : "22222222";
}
async function verify(id, code, identity = actor, partial = context) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const found = await db.query(
      "SELECT code_digest,attempts,consumed FROM login_fixture WHERE id=$1 AND actor=$2 AND context=$3 FOR UPDATE",
      [id, identity, partial],
    );
    if (
      !found.rowCount ||
      found.rows[0].consumed ||
      found.rows[0].attempts >= 5
    ) {
      await db.query("COMMIT");
      return "DENIED";
    }
    const live = await db.query(
      "SELECT clock_timestamp() < expires_at AS valid FROM login_fixture WHERE id=$1",
      [id],
    );
    if (!live.rows[0].valid) {
      await db.query("COMMIT");
      return "DENIED";
    }
    if (!verifyLoginCode(id, code, found.rows[0].code_digest, key)) {
      await db.query(
        "UPDATE login_fixture SET attempts=attempts+1 WHERE id=$1 AND clock_timestamp() < expires_at",
        [id],
      );
      await db.query("COMMIT");
      return "DENIED";
    }
    const changed = await db.query(
      "UPDATE login_fixture SET consumed=true WHERE id=$1 AND clock_timestamp() < expires_at RETURNING id",
      [id],
    );
    await db.query("COMMIT");
    return changed.rowCount === 1 ? "CONSUMED" : "DENIED";
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
(async () => {
  await pool.query(
    "CREATE TABLE login_fixture(id uuid PRIMARY KEY, actor uuid NOT NULL, context uuid NOT NULL, code_digest char(64) NOT NULL, attempts int NOT NULL CHECK(attempts BETWEEN 0 AND 5), expires_at timestamptz NOT NULL, consumed boolean NOT NULL DEFAULT false)",
  );
  const before = await create();
  assert.match(
    (
      await pool.query("SELECT code_digest FROM login_fixture WHERE id=$1", [
        before.id,
      ])
    ).rows[0].code_digest,
    /^[a-f0-9]{64}$/,
  );
  assert.equal(await verify(before.id, before.code), "CONSUMED");
  assert.equal(await verify(before.id, before.code), "DENIED");
  const bounds = await pool.query(
    `SELECT '2026-01-01T00:09:59.999Z'::timestamptz < '2026-01-01T00:10:00Z'::timestamptz AS before, '2026-01-01T00:10:00Z'::timestamptz < '2026-01-01T00:10:00Z'::timestamptz AS exact`,
  );
  assert.deepEqual(bounds.rows[0], { before: true, exact: false });
  const expired = await create(0, true);
  assert.equal(await verify(expired.id, expired.code), "DENIED");
  const four = await create(4);
  assert.equal(await verify(four.id, four.code), "CONSUMED");
  const five = await create(4);
  assert.equal(await verify(five.id, wrongCode(five.code)), "DENIED");
  assert.equal(await verify(five.id, five.code), "DENIED");
  const race = await create(4);
  assert.deepEqual(
    await Promise.all([
      verify(race.id, wrongCode(race.code)),
      verify(race.id, wrongCode(race.code)),
    ]),
    ["DENIED", "DENIED"],
  );
  assert.equal(
    (
      await pool.query("SELECT attempts FROM login_fixture WHERE id=$1", [
        race.id,
      ])
    ).rows[0].attempts,
    5,
  );
  const mixed = await create(4);
  const outcomes = await Promise.all([
    verify(mixed.id, mixed.code),
    verify(mixed.id, wrongCode(mixed.code)),
  ]);
  assert.ok(outcomes.filter((x) => x === "CONSUMED").length <= 1);
  const state = (
    await pool.query(
      "SELECT attempts,consumed FROM login_fixture WHERE id=$1",
      [mixed.id],
    )
  ).rows[0];
  assert.ok(
    (state.consumed && state.attempts === 4) ||
      (!state.consumed && state.attempts === 5),
  );
  const scoped = await create();
  assert.equal(await verify(scoped.id, scoped.code, randomUUID()), "DENIED");
  assert.equal(
    await verify(scoped.id, scoped.code, actor, randomUUID()),
    "DENIED",
  );
  assert.equal(await verify(scoped.id, scoped.code), "CONSUMED");
  const double = await create();
  const results = await Promise.all([
    verify(double.id, double.code),
    verify(double.id, double.code),
  ]);
  assert.equal(results.filter((x) => x === "CONSUMED").length, 1);
  const rolledBack = await create();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("UPDATE login_fixture SET consumed=true WHERE id=$1", [
      rolledBack.id,
    ]);
    await client.query("ROLLBACK");
  } finally {
    client.release();
  }
  assert.equal(await verify(rolledBack.id, rolledBack.code), "CONSUMED");
  console.log(
    "PASS: 10 synthetic transaction scenarios with HMAC codes; exact boundary tested as SQL predicate, not real-time scheduling",
  );
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
