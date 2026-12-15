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
  return module.exports.createLocalVoiceFeedback;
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
  const create = await load(window);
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
  const create = await load({});
  const states = [];
  create((s) => states.push(s)).play("proposal", 1);
  assert.deepEqual(states, ["unavailable"]);
  const env = fake([
    { lang: "es-MX", localService: false },
    { lang: "en-US", localService: true },
  ]);
  const controller = (await load(env.window))((s) => states.push(s));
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
