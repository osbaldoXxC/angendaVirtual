import assert from "node:assert/strict";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
const base = new PrismaPg({
  host: "/socket",
  database: "postgres",
  user: "postgres",
  max: 2,
});
const direct = new PrismaClient({ adapter: base });
const sql = (text) => ({ sql: text, args: [], argTypes: [] });
function overrides(target, fields) {
  return new Proxy(target, {
    get(object, key) {
      if (Object.hasOwn(fields, key)) return fields[key];
      const value = Reflect.get(object, key);
      return typeof value === "function" ? value.bind(object) : value;
    },
  });
}
const wrapped = overrides(base, {
  async connect() {
    const ordinary = await base.connect();
    return overrides(ordinary, {
      async startTransaction(level) {
        const pg = await ordinary.startTransaction(level);
        return overrides(pg, {
          options: { usePhantomQuery: true },
          async commit() {
            try {
              await pg.executeRaw(
                sql("PREPARE TRANSACTION 't032-prisma-fixture'"),
              );
            } finally {
              await pg.commit();
            }
          },
          async rollback() {
            try {
              await pg.executeRaw(sql("ROLLBACK"));
            } finally {
              await pg.rollback();
            }
          },
        });
      },
    });
  },
});
const prepared = new PrismaClient({ adapter: wrapped });
try {
  await direct.$executeRawUnsafe(
    "CREATE TABLE t032_driver_fixture (id int primary key)",
  );
  await prepared.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("INSERT INTO t032_driver_fixture VALUES (1)");
  });
  assert.deepEqual(
    await direct.$queryRawUnsafe("SELECT gid FROM pg_prepared_xacts"),
    [{ gid: "t032-prisma-fixture" }],
  );
  assert.deepEqual(
    await direct.$queryRawUnsafe("SELECT id FROM t032_driver_fixture"),
    [],
  );
  await direct.$executeRawUnsafe("COMMIT PREPARED 't032-prisma-fixture'");
  assert.deepEqual(
    await direct.$queryRawUnsafe("SELECT id FROM t032_driver_fixture"),
    [{ id: 1 }],
  );
  await assert.rejects(
    prepared.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("INSERT INTO t032_driver_fixture VALUES (2)");
      throw new Error("test rollback");
    }),
    { message: "test rollback" },
  );
  assert.deepEqual(
    await direct.$queryRawUnsafe("SELECT gid FROM pg_prepared_xacts"),
    [],
  );
  assert.deepEqual(
    await direct.$queryRawUnsafe("SELECT id FROM t032_driver_fixture"),
    [{ id: 1 }],
  );
  console.log(
    "RPO_PRISMA_PREPARE wrapped_tx=prepared visible_before_decision=0 commit=visible rollback=clean",
  );
} finally {
  await prepared.$disconnect();
  await direct.$disconnect();
}
