// Real Web Audio capture from an in-memory PCM source. No microphone permission
// or persistent audio is required. Backend capabilities remain in the test host.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright-core");
const esbuild = require("esbuild");

module.exports = async function drive({
  samples,
  configure,
  transcribe,
  stream,
  streamEveryTurn = false,
  interruptFirst = false,
  prepare,
  count = 2,
  recover = [],
}) {
  const source = `import React from "react";
    import {createRoot} from "react-dom/client";
    import {NluConversation} from "./src/NluConversation";
    import {createLiveCapture} from "./src/ari-live-capture";
    let captures=0;
    const transport={close(){},voice:{
      beginLive:(revision,signal,partial)=>window.stream && (${streamEveryTurn} || captures++%2===0)
        ?createLiveCapture(revision,signal,(_path,body)=>window.stream(body),partial)
        :undefined,
      configure:choice=>window.configure(choice),
      transcribe:async(blob,signal,revision)=>window.transcribe(Array.from(new Uint8Array(await blob.arrayBuffer())),revision),
      prepare:input=>window.interpret(input)
    }};
    const root=createRoot(document.getElementById("root"));
    window.render=()=>root.render(<NluConversation sessionKey="fixture" transport={transport} interaction="chat" active={true} locale="es-MX" onClose={()=>{}} onUnauthorized={()=>{}}/>);
    window.render();`;
  const bundle = await esbuild.build({
    stdin: {
      contents: source,
      loader: "tsx",
      resolveDir: path.resolve(__dirname, "../.."),
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    define: { "import.meta.env": "{}" },
  });
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(15000);
    await page.route("**/*", (route) =>
      route.fulfill(
        route.request().resourceType() === "document"
          ? { contentType: "text/html", body: '<div id="root"></div>' }
          : { json: { conversations: [] } },
      ),
    );
    await page.goto("https://localhost/");
    if (stream) await page.exposeFunction("stream", stream);
    await page.exposeFunction("configure", configure);
    await page.exposeFunction("transcribe", async (bytes, revision) => {
      const wav = Buffer.from(bytes);
      bytes.fill(0);
      try {
        return await transcribe(wav, revision);
      } finally {
        wav.fill(0);
      }
    });
    await page.exposeFunction("interpret", prepare);
    await page.evaluate((data) => {
      window.openings = 0;
      window.ended = [];
      window.spoken = [];
      window.cancelled = 0;
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: {
          getUserMedia: async () => {
            window.openings++;
            const ctx = new AudioContext({ sampleRate: 16000 });
            await ctx.resume();
            const dest = ctx.createMediaStreamDestination();
            window.track = dest.stream.getAudioTracks()[0];
            window.say = () => {
              const pcm = ctx.createBuffer(1, data ? data.length : 8000, 16000);
              const values = pcm.getChannelData(0);
              for (let i = 0; i < values.length; i++)
                values[i] = data ? data[i] / 32768 : Math.sin(i * 0.13) * 0.2;
              const src = ctx.createBufferSource();
              src.buffer = pcm;
              src.connect(dest);
              src.start();
            };
            return dest.stream;
          },
        },
      });
      if (data) {
        const speak = speechSynthesis.speak.bind(speechSynthesis);
        speechSynthesis.speak = (u) => {
          u.addEventListener("start", () => window.spoken.push(u.text));
          u.addEventListener("end", () => window.ended.push(u.text));
          u.addEventListener("error", (e) => (window.failure = e.error));
          speak(u);
        };
        speechSynthesis.getVoices();
      } else {
        Object.defineProperty(window, "SpeechSynthesisUtterance", {
          value: class {
            constructor(text) {
              this.text = text;
            }
          },
        });
        Object.defineProperty(window, "speechSynthesis", {
          value: {
            getVoices: () => [{ localService: true, lang: "es-MX" }],
            speak(u) {
              window.spoken.push(u.text);
              u.onstart?.();
              queueMicrotask(() => {
                window.ended.push(u.text);
                u.onend?.();
              });
            },
            cancel() {
              window.cancelled++;
            },
          },
        });
      }
    }, samples ?? null);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const button = (name) => page.getByRole("button", { name, exact: true });
    if (samples)
      await page.waitForFunction(() =>
        speechSynthesis
          .getVoices()
          .some((v) => v.localService && v.lang.startsWith("es")),
      );
    await button("Grabar instrucción").click();
    await button("Iniciar llamada con Ari").click();
    const ready = page.locator(
      '[data-session="ACTIVE"][data-turn="LISTENING"]',
    );
    await ready.waitFor();
    for (const hint of recover) {
      await page.evaluate(() => {
        const status = document.querySelector("[data-turn]");
        window.turnStates = [];
        const observer = new MutationObserver(() => {
          window.turnStates.push(status.dataset.turn);
          if (status.dataset.turn === "LISTENING") observer.disconnect();
        });
        observer.observe(status, {
          attributes: true,
          attributeFilter: ["data-turn"],
        });
        window.say();
      });
      await page
        .waitForFunction(
          () => window.turnStates.includes("USER_SPEAKING"),
          null,
          { timeout: 5000 },
        )
        .catch(async (error) => {
          throw new Error(
            JSON.stringify(
              await page.evaluate(() => [
                window.turnStates,
                document.body.innerText,
              ]),
            ),
            { cause: error },
          );
        });
      await ready.waitFor();
      assert.equal(
        await page.locator(".assistant-user-message, .assistant-reply").count(),
        0,
      );
      assert.deepEqual(await page.evaluate(() => window.spoken), []);
      assert.deepEqual(await page.evaluate(() => window.ended), []);
      const hints = await page.getByText(/Sigo escuchando/).allTextContents();
      assert.deepEqual(hints, hint ? [hint] : []);
    }
    if (interruptFirst) {
      await page.evaluate(() => window.say());
      await page.locator('[data-turn="PROCESSING"]').waitFor();
    }
    for (let i = 0; i < count; i++) {
      assert.equal(
        await page
          .locator(".assistant-composer, .assistant-send, textarea")
          .count(),
        0,
      );
      assert.equal(
        await page.getByText(/Revisa y corrige la transcripción/).count(),
        0,
      );
      await page.evaluate(() => {
        window.render();
        window.say();
      });
      try {
        await page.waitForFunction(
          (i) => window.ended.length > i || window.failure,
          i,
          { timeout: 30000 },
        );
        await ready.waitFor();
      } catch (error) {
        throw Error(
          (await page.locator(".assistant-conversation").innerText()) +
            " / " +
            (await page.evaluate(() =>
              JSON.stringify([window.spoken, window.ended, window.failure]),
            )),
          { cause: error },
        );
      }
      const observed = await page.evaluate(() => ({
        openings: window.openings,
        spoken: window.spoken,
        ended: window.ended,
        failure: window.failure,
      }));
      assert.equal(observed.failure, undefined);
      assert.equal(await page.getByText(/Sigo escuchando/).count(), 0);
      assert.equal(observed.openings, 1);
      assert.equal(observed.spoken.length, i + 1);
      assert.deepEqual(observed.ended, observed.spoken);
      assert.equal(
        await page.locator(".assistant-user-message").count(),
        i + 1 + Number(interruptFirst),
        JSON.stringify(observed),
      );
      const replies = await page.locator(".assistant-reply").allTextContents();
      assert.deepEqual(replies, observed.spoken);
      assert.equal(replies[0], "¡Hola! ¿Qué deseas hacer con tu agenda?");
    }
    await button("Finalizar llamada").click();
    await page.locator(".assistant-composer").waitFor();
    await page.waitForFunction(() => window.track.readyState === "ended");
    assert.equal(await button("Finalizar llamada").count(), 0);
  } finally {
    await browser.close();
  }
};
