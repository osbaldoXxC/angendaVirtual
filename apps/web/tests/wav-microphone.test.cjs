const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const vm = require("node:vm");
const esbuild = require("esbuild");

async function setup() {
  const bundle = await esbuild.build({
    entryPoints: [path.resolve(__dirname, "../src/wavMicrophone.ts")],
    bundle: true,
    write: false,
    platform: "browser",
    format: "cjs",
  });
  let processor, releaseClose;
  const closed = new Promise((resolve) => {
    releaseClose = resolve;
  });
  const track = { stop() {}, addEventListener() {}, removeEventListener() {} };
  const node = () => ({ connect() {}, disconnect() {} });
  class AudioContext {
    sampleRate = 16000;
    state = "running";
    destination = {};
    resume() {
      return Promise.resolve();
    }
    close() {
      return closed;
    }
    createMediaStreamSource() {
      return node();
    }
    createScriptProcessor() {
      processor = node();
      return processor;
    }
    createGain() {
      return { ...node(), gain: { value: 1 } };
    }
  }
  const module = { exports: {} };
  vm.runInNewContext(bundle.outputFiles[0].text, {
    module,
    exports: module.exports,
    AudioContext,
    AbortSignal,
    DOMException,
    Blob,
    ArrayBuffer,
    DataView,
    Uint8Array,
    Int16Array,
    Number,
    Math,
    Promise,
    setTimeout,
    clearTimeout,
    navigator: {
      mediaDevices: {
        getUserMedia: async () => ({
          getTracks: () => [track],
          getAudioTracks: () => [track],
        }),
      },
    },
  });
  return {
    start: module.exports.startWavCapture,
    processor: () => processor,
    releaseClose,
  };
}

test("cancelación durante cierre descarta audio ya capturado", async () => {
  const env = await setup(),
    controller = new AbortController();
  const capture = await env.start(controller.signal);
  env.processor().onaudioprocess({
    inputBuffer: { getChannelData: () => new Float32Array([0.3]) },
  });
  capture.stop();
  controller.abort();
  env.releaseClose();
  await assert.rejects(capture.result, { name: "AbortError" });
});

test("rechaza exceso de duración sin entregar un fragmento truncado", async () => {
  const env = await setup(),
    controller = new AbortController();
  const capture = await env.start(controller.signal);
  env.processor().onaudioprocess({
    inputBuffer: { getChannelData: () => new Float32Array(960001).fill(0.3) },
  });
  env.releaseClose();
  await assert.rejects(capture.result, /exceeds limit/);
});
