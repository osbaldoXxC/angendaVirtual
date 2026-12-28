const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const vm = require("node:vm");
const fs = require("node:fs");
const ts = require("typescript");

async function setup() {
  const source = fs.readFileSync(
    path.resolve(__dirname, "../src/jobPolling.ts"),
    "utf8",
  );
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    AbortController,
    setTimeout,
    clearTimeout,
    Date,
    Number,
    Math,
    Error,
  });
  return module.exports.jobPollingQuery;
}

test("configura clave aislada y sondeo acotado hasta estado terminal", async () => {
  const build = await setup(),
    session = new AbortController();
  let clock = 100;
  const base = {
    scope: { actor: "a", owner: "o", session: "s", job: "j" },
    expiresAt: 10000,
    intervalMs: 1000,
    enabled: true,
    sessionSignal: session.signal,
    isCurrent: () => true,
    read: async () => ({ terminal: false }),
    isTerminal: (x) => x.terminal,
    now: () => clock,
  };
  const query = build(base);
  assert.deepEqual(Array.from(query.queryKey), ["nlu-job", "a", "o", "s", "j"]);
  assert.notDeepEqual(
    Array.from(query.queryKey),
    Array.from(
      build({ ...base, scope: { ...base.scope, session: "other" } }).queryKey,
    ),
  );
  assert.equal(query.refetchInterval({ state: {} }), 1000);
  assert.equal(
    query.refetchInterval({ state: { data: { terminal: true } } }),
    false,
  );
  assert.equal(query.refetchInterval({ state: { error: new Error() } }), false);
  assert.equal(query.retry, false);
  assert.equal(query.gcTime, 0);
  clock = 10000;
  assert.equal(query.refetchInterval({ state: {} }), false);
  await assert.rejects(query.queryFn({ signal: new AbortController().signal }));
  assert.throws(() => build({ ...base, intervalMs: 999 }));
  assert.throws(() => build({ ...base, intervalMs: 5001 }));
});

test("cancela lectura y descarta respuesta tardía al invalidar sesión u observador", async () => {
  const build = await setup();
  for (const invalidate of ["session", "observer", "scope", "expiry"]) {
    let release,
      current = true,
      clock = 100;
    const session = new AbortController(),
      observer = new AbortController();
    const query = build({
      scope: { actor: "a", owner: "o", session: "s", job: "j" },
      expiresAt: 10000,
      intervalMs: 5000,
      enabled: true,
      sessionSignal: session.signal,
      isCurrent: () => current,
      now: () => clock,
      isTerminal: () => false,
      read: (signal) =>
        new Promise((resolve) => {
          release = () => resolve(signal.aborted);
        }),
    });
    const pending = query.queryFn({ signal: observer.signal });
    if (invalidate === "session") session.abort();
    if (invalidate === "observer") observer.abort();
    if (invalidate === "scope") current = false;
    if (invalidate === "expiry") clock = 10000;
    release();
    await assert.rejects(pending);
  }
});
