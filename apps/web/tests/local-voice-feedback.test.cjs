const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const vm = require("node:vm");
const esbuild = require("esbuild");

async function load(window) {
  const bundle = await esbuild.build({
    entryPoints: [path.resolve(__dirname, "../src/localVoiceFeedback.ts")],
    bundle: true,
    write: false,
    platform: "browser",
    format: "cjs",
  });
  const module = { exports: {} };
  vm.runInNewContext(bundle.outputFiles[0].text, {
    module,
    exports: module.exports,
    window,
  });
  return module.exports;
}
function fake(voices) {
  const calls = [];
  const synth = {
    speaking: false,
    pending: false,
    paused: false,
    getVoices: () => voices,
    speak: (value) => calls.push(["speak", value]),
    cancel: () => calls.push(["cancel"]),
    pause: () => calls.push(["pause"]),
    resume: () => calls.push(["resume"]),
  };
  class Utterance {
    constructor(text) {
      this.text = text;
    }
  }
  return {
    window: { speechSynthesis: synth, SpeechSynthesisUtterance: Utterance },
    synth,
    calls,
  };
}

test("fixed local voices, state, busy protection and late events", async () => {
  const remote = { lang: "es-MX", localService: false };
  const spain = { lang: "es-ES", localService: true };
  const mexico = { lang: "es-MX", localService: true };
  const { window, synth, calls } = fake([remote, spain, mexico]);
  const { createLocalVoiceFeedback: create } = await load(window);
  const states = [];
  const controller = create((value) => states.push(value));
  controller.play("arbitrary private string", 1);
  controller.play("review", 1.1);
  assert.equal(calls.length, 0);
  controller.play("review", 1.25);
  assert.equal(calls.length, 1);
  const utterance = calls[0][1];
  assert.equal(utterance.voice, mexico);
  assert.equal(utterance.rate, 1.25);
  assert.equal(utterance.text, "Revisa la transcripción antes de continuar.");
  const late = utterance.onend;
  utterance.onstart();
  synth.speaking = true;
  controller.play("proposal", 1);
  assert.equal(calls.length, 1);
  controller.pause();
  controller.resume();
  assert.deepEqual(
    calls.slice(1).map((c) => c[0]),
    ["pause", "resume"],
  );
  controller.stop();
  assert.equal(calls.at(-1)[0], "cancel");
  assert.equal(states.at(-1), "idle");
  late();
  assert.equal(states.at(-1), "idle");
  synth.speaking = false;
  controller.play("answer", 2);
  assert.notEqual(calls.at(-1)[1].text, utterance.text);
  calls.at(-1)[1].onend();
  assert.equal(states.at(-1), "idle");
  controller.play("unsupported", 1);
  assert.equal(
    calls.at(-1)[1].text,
    "No tengo autorización para realizar esa acción y no fui desarrollado para esa función",
  );
  synth.pending = true;
  controller.stop();
  assert.equal(calls.at(-1)[0], "cancel");
});

test("missing or remote voice degrades and never interrupts foreign speech", async () => {
  const { createLocalVoiceFeedback: create } = await load({});
  const states = [];
  create((s) => states.push(s)).play("proposal", 1);
  assert.deepEqual(states, ["unavailable"]);
  const env = fake([
    { lang: "es-MX", localService: false },
    { lang: "en-US", localService: true },
  ]);
  const controller = (await load(env.window)).createLocalVoiceFeedback((s) =>
    states.push(s),
  );
  controller.play("proposal", 1);
  assert.equal(states.at(-1), "unavailable");
  assert.equal(env.calls.length, 0);
  env.synth.speaking = true;
  controller.play("proposal", 1);
  controller.stop();
  assert.equal(env.calls.length, 0);
  env.synth.speaking = false;
  env.synth.getVoices = () => [{ lang: "es-GT", localService: true }];
  controller.play("proposal", 0.5);
  const utterance = env.calls.at(-1)[1];
  utterance.onstart();
  env.synth.pending = true;
  controller.stop();
  assert.equal(env.calls.filter((c) => c[0] === "cancel").length, 0);
});

test("a synchronous stop before speak keeps this notice out of the browser queue", async () => {
  const { window, calls } = fake([{ lang: "es-MX", localService: true }]);
  const { createLocalVoiceFeedback: create } = await load(window);
  const states = [];
  let revoke = true;
  const controller = create((state) => {
    states.push(state);
    if (state === "playing" && revoke) controller.stop();
  });

  controller.play("review", 1);
  assert.deepEqual(states, ["playing", "idle"]);
  assert.deepEqual(calls, []);

  revoke = false;
  controller.play("proposal", 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "speak");
  assert.equal(calls[0][1].text, "Hay una propuesta para revisar.");
});

test("a browser completion during a playback control leaves the notice idle", async () => {
  const { window, synth, calls } = fake([
    { lang: "es-MX", localService: true },
  ]);
  const { createLocalVoiceFeedback: create } = await load(window);
  const states = [];
  const controller = create((state) => states.push(state));
  for (const action of ["pause", "resume"]) {
    controller.play("review", 1);
    const utterance = calls.at(-1)[1];
    utterance.onstart();
    if (action === "resume") controller.pause();
    const original = synth[action];
    synth[action] = () => utterance.onend();
    controller[action]();
    assert.equal(states.at(-1), "idle");
    synth[action] = original;
  }
});

test("a failed playback control retires the notice and preserves the text fallback", async () => {
  const { window, synth, calls } = fake([
    { lang: "es-MX", localService: true },
  ]);
  const states = [];
  const controller = (await load(window)).createLocalVoiceFeedback((state) =>
    states.push(state),
  );
  for (const action of ["pause", "resume"]) {
    const original = synth[action];
    controller.play("review", 1);
    const utterance = calls.at(-1)[1];
    const lateEnd = utterance.onend;
    utterance.onstart();
    if (action === "resume") controller.pause();
    synth[action] = () => {
      throw new Error("Synthetic engine failure");
    };

    controller[action]();

    assert.equal(calls.at(-1)[0], "cancel");
    assert.equal(utterance.onend, null);
    assert.equal(states.at(-1), "unavailable");
    lateEnd();
    assert.equal(states.at(-1), "unavailable");
    synth[action] = original;
  }
  controller.play("proposal", 1);
  assert.equal(calls.at(-1)[0], "speak");
  assert.equal(states.at(-1), "playing");
});

test("an exception after submitting a notice stops the owned playback", async () => {
  const { window, synth, calls } = fake([
    { lang: "es-MX", localService: true },
  ]);
  const states = [];
  const controller = (await load(window)).createLocalVoiceFeedback((state) =>
    states.push(state),
  );
  const speak = synth.speak;
  let lateEnd;
  synth.speak = (utterance) => {
    speak(utterance);
    lateEnd = utterance.onend;
    synth.speaking = true;
    utterance.onstart();
    throw new Error("Synthetic failure after the engine accepted the notice");
  };
  synth.cancel = () => {
    calls.push(["cancel"]);
    synth.speaking = false;
  };
  controller.play("answer", 1);
  assert.deepEqual(
    calls.map(([operation]) => operation),
    ["speak", "cancel"],
  );
  assert.equal(states.at(-1), "unavailable");
  assert.equal(calls[0][1].onend, null);
  lateEnd();
  assert.equal(states.at(-1), "unavailable");

  synth.speak = speak;
  controller.play("review", 1);
  assert.equal(calls.at(-1)[0], "speak");
  assert.equal(states.at(-1), "playing");
});

test("speech selection is silent without fresh verified permission or consent", async () => {
  const { selectLocalSpeech } = await load({});
  const parts = [
    { field: "name", text: "Persona ficticia" },
    { field: "case", text: "Expediente sintético" },
    { field: "address", text: "Dirección ficticia" },
    { field: "time", text: "Horario ficticio" },
    { field: "reason", text: "Motivo ficticio" },
    { field: "unclassified", text: "Campo desconocido" },
  ];
  const context = {
    source: "voice",
    authorizationVerified: true,
    visible: true,
  };
  assert.equal(selectLocalSpeech(parts, context), null);
  assert.equal(
    selectLocalSpeech(parts, { ...context, preferences: { notices: true } }),
    null,
  );
  const preferences = {
    notices: true,
    name: true,
    time: true,
    unclassified: true,
  };
  assert.equal(
    selectLocalSpeech(parts, { ...context, preferences }),
    "Persona ficticia Horario ficticio",
  );
  for (const disabled of [
    { source: "text" },
    { authorizationVerified: false },
    { authorizationVerified: undefined },
    { visible: false },
    { preferences: { ...preferences, notices: false } },
  ]) {
    assert.equal(
      selectLocalSpeech(parts, { ...context, preferences, ...disabled }),
      null,
    );
  }
});

test("each consent combination selects only its own fields and rechecks revocation", async () => {
  const { selectLocalSpeech } = await load({});
  const fields = ["name", "case", "address", "time", "reason"];
  const parts = fields.map((field) => ({ field, text: "fixture-" + field }));
  const preferences = { notices: true };
  const context = {
    source: "voice",
    authorizationVerified: true,
    visible: true,
    preferences,
  };
  for (let mask = 0; mask < 2 ** fields.length; mask++) {
    const selected = [];
    for (const [index, field] of fields.entries()) {
      preferences[field] = Boolean(mask & (1 << index));
      if (preferences[field]) selected.push("fixture-" + field);
    }
    assert.equal(selectLocalSpeech(parts, context), selected.join(" ") || null);
    context.authorizationVerified = false;
    assert.equal(selectLocalSpeech(parts, context), null);
    context.authorizationVerified = true;
  }
  preferences.case = false;
  assert.equal(
    selectLocalSpeech(parts, context),
    "fixture-name fixture-address fixture-time fixture-reason",
  );
  assert.equal(parts[1].text, "fixture-case");
});

test("inherited values cannot stand in for verified consent", async () => {
  const { selectLocalSpeech } = await load({});
  const parts = [{ field: "case", text: "Expediente ficticio" }];
  const base = { source: "voice", authorizationVerified: true, visible: true };
  const preferences = { notices: true, case: true };
  for (const context of [
    {
      ...base,
      preferences: Object.assign(Object.create({ case: true }), {
        notices: true,
      }),
    },
    {
      ...base,
      preferences: Object.assign(Object.create({ notices: true }), {
        case: true,
      }),
    },
    Object.assign(Object.create(base), { preferences }),
    Object.assign(Object.create({ preferences }), base),
  ]) {
    assert.equal(selectLocalSpeech(parts, context), null);
  }
  const verified = { ...base, preferences };
  const privateFragment = {
    field: "case",
    get text() {
      throw new Error("must not read getter");
    },
  };
  assert.equal(selectLocalSpeech([privateFragment], verified), null);
  assert.equal(selectLocalSpeech([Object.create(parts[0])], verified), null);
});
