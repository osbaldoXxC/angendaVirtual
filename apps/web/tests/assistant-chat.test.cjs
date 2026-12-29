const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const esbuild = require("esbuild");
const { chromium } = require("playwright-core");

test("chat sends text, edits and only applies the reviewed proposal after explicit confirmation", async (t) => {
  const root = path.resolve(__dirname, "..");
  const { outputFiles } = await esbuild.build({
    entryPoints: [path.join(root, "src/main.tsx")],
    outdir: path.join(root, "dist"),
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    jsx: "automatic",
    define: {
      "import.meta.env": JSON.stringify({
        VITE_AGENDA_NLU_TEXT: "1",
        VITE_AGENDA_NLU_VOICE: "1",
      }),
    },
  });
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({
      locale: "es-MX",
      timezoneId: "America/Mexico_City",
      viewport: { width: 1220, height: 820 },
    });
    page.setDefaultTimeout(8000);
    const requests = [],
      actions = [];
    const id = "11111111-1111-4111-8111-111111111111";
    const controls = [],
      voiceRequests = [];
    const visitText =
      "puedes crear una cita para mañana a las diez once y engullir llega al registro público a por una acta de nacimiento";
    const corrected = [];
    const answers = [];
    let confirmationCount = 0;
    const revisedProposal = "22222222-2222-4222-8222-222222222222";
    const corrections = [];
    let learningEnabled = false;
    let automaticallyPrepared = 0;
    const restaurant =
      "quiero una cita para mañana a las diez en un restaurante";
    let loads = 0;
    let expiredAccess = false;
    let renewals = 0;
    await page.route("**/*", (route) => {
      const request = route.request(),
        url = new URL(request.url());
      const endpoint = url.pathname;
      if (expiredAccess && endpoint === "/api/v1/auth/refresh") {
        renewals++;
        expiredAccess = false;
        return route.fulfill({ status: 204 });
      }
      if (
        expiredAccess &&
        (endpoint === "/api/v1/auth/sessions" ||
          endpoint === "/api/v1/ml/voice/configure")
      )
        return route.fulfill({ status: 401 });
      if (endpoint === "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><html lang="es"><body><div id="root"></div></body></html>',
        });
      if (
        endpoint === "/ari-compact.webp" ||
        endpoint === "/agenda-virtual.webp" ||
        endpoint === "/agenda-mark.webp"
      )
        return route.fulfill({
          path: path.join(root, "public", endpoint.slice(1)),
        });
      if (endpoint.startsWith("/api/v1/ml/history/recent/"))
        return route.fulfill({ json: { conversations: [] } });
      if (endpoint === "/api/v1/appointments/list") loads++;
      if (endpoint === "/api/v1/ml/") {
        requests.push(request.postDataJSON().text);
        controls.push(request.postDataJSON().controls);
        return route.fulfill({ status: 201, json: { id } });
      }
      if (endpoint === "/api/v1/ml/" + id) {
        if (requests.at(-1) === "hola")
          return route.fulfill({
            json: {
              status: "SUCCEEDED",
              result: {
                status: "clarification_required",
                questions: ["¿Qué deseas hacer con tu agenda?"],
              },
            },
          });
        return route.fulfill({
          json: {
            status: "SUCCEEDED",
            result: {
              status: "review",
              views: [
                {
                  proposalId: id,
                  action: "CREATE_EVENT",
                  scope: "OWN",
                  expiresAt: Date.now() + 60000,
                  fields: {
                    title: "Taller",
                    place: "Oficina",
                    reason: "Planificación",
                    modality: "VIRTUAL",
                    startsAt: "2028-05-20T10:00:00-06:00",
                    timeZone: "America/Mexico_City",
                    visibility: "PRIVATE",
                    priority: "NORMAL",
                  },
                },
              ],
            },
          },
        });
      }
      if (endpoint.includes("/voice/")) {
        voiceRequests.push(endpoint);
        if (endpoint.endsWith("/voice/learning")) {
          if (request.method() === "POST")
            learningEnabled = request.postDataJSON().action === "enable";
          return route.fulfill({
            json: { enabled: learningEnabled, available: true },
          });
        }
        if (endpoint.endsWith("/configure"))
          return route.fulfill({
            json: { status: "configured", id, revision: 1, corrections: true },
          });
        if (endpoint.endsWith("/correction")) {
          corrections.push(request.postDataJSON());
          return route.fulfill({ json: { status: "evaluated" } });
        }
        if (endpoint.includes("/confirm/")) {
          const proof = confirmationCount < 3 ? id : revisedProposal;
          assert.equal(
            endpoint,
            "/api/v1/ml/voice/" + id + "/confirm/1/" + proof,
          );
          assert.equal(request.headers()["content-type"], "audio/wav");
          assert.equal(
            request.postDataBuffer().toString("ascii", 0, 4),
            "RIFF",
          );
          confirmationCount++;
          if (confirmationCount === 3)
            return route.fulfill({
              json: {
                status: "review_required",
                text: "Confirmo cita, pero a las once de la mañana",
                revision: 16,
              },
            });
          return route.fulfill({
            json: {
              status:
                confirmationCount === 1
                  ? "repeat_phrase"
                  : confirmationCount === 2
                    ? "repeat"
                    : "created",
            },
          });
        }
        if (endpoint.endsWith("/transcribe/1") && answers.length)
          return route.fulfill({ json: answers.shift() });
        if (endpoint.endsWith("/prepare")) {
          const body = request.postDataJSON();
          if (body.text === restaurant) {
            assert.equal(body.revision, 9);
            return route.fulfill({
              json: {
                status: "clarification_required",
                questions: ["¿A qué hora quieres ir?"],
                transcriptRevision: 11,
              },
            });
          }
          if (body.text === "Abre la radio" && body.revision === 19) {
            return route.fulfill({
              json: {
                status: "unsupported",
                questions: ["Solo puedo ayudarte con tu agenda."],
              },
            });
          }
          if (body.text === "Agenda taller" && body.revision === 21) {
            automaticallyPrepared++;
            return route.fulfill({
              json: {
                status: "clarification_required",
                questions: ["¿En qué lugar?"],
              },
            });
          }
          if (body.text === visitText) {
            assert.equal(body.revision, 2);
            return route.fulfill({
              json: {
                status: "clarification_required",
                questions: ["¿A qué hora quieres ir?"],
                transcriptRevision: 3,
              },
            });
          }
          if ([3, 15, 16].includes(body.revision)) {
            corrected.push(body);
            return route.fulfill({
              json: {
                status: "review",
                views: [
                  {
                    proposalId: body.revision === 16 ? revisedProposal : id,
                    expiresAt: Date.now() + 60000,
                    action: "CREATE_EVENT",
                    scope: "OWN",
                    fields: {
                      title:
                        body.revision === 3 ? "Acta de nacimiento" : "Desayuno",
                      reason:
                        body.revision === 3
                          ? "acta de nacimiento"
                          : "desayuno con Luis Pérez",
                      place:
                        body.revision === 3
                          ? "Registro público"
                          : "Restaurante",
                      modality: "IN_PERSON",
                      address:
                        body.revision === 3
                          ? "Calle Azul 10"
                          : "Calle Flores 10",
                      startsAt:
                        body.revision === 3
                          ? "2028-05-20T11:15:00-06:00"
                          : body.revision === 16
                            ? "2028-05-20T11:00:00-05:00"
                            : "2028-05-20T10:00:00-05:00",
                      timeZone:
                        body.revision === 3
                          ? "America/Mexico_City"
                          : "America/Bogota",
                      visibility: "PRIVATE",
                      priority: "NORMAL",
                    },
                  },
                ],
              },
            });
          }
          assert.equal(request.postDataJSON().text, "Agenda taller mañana");
          assert.equal(request.postDataJSON().revision, 2);
          return route.fulfill({
            json: {
              status: "clarification_required",
              questions: ["¿En qué lugar?"],
            },
          });
        }
        if (endpoint.endsWith("/transcribe/1"))
          return route.fulfill({
            json: {
              status: "review_required",
              revision: 2,
              text: "Agenda taller",
            },
          });
        return route.fulfill({ json: {} });
      }
      if (endpoint.endsWith("/click")) {
        actions.push(request.postDataJSON());
        if (request.postDataJSON().action === "discard")
          return route.fulfill({ json: { status: "discarded" } });
        return route.fulfill({ json: { status: "created" } });
      }
      return route.fulfill({
        json: {
          currentSessionId: id,
          ownerId: id,
          calendarId: id,
          items: [],
          nextCursor: null,
        },
      });
    });
    await page.goto("https://agenda.invalid/");
    const mount = async () => {
      await page.addStyleTag({
        content: outputFiles.find((f) => f.path.endsWith(".css")).text,
      });
      await page.addScriptTag({
        content: outputFiles.find((f) => f.path.endsWith(".js")).text,
      });
    };
    await mount();
    const button = (name) => page.getByRole("button", { name });
    const navigate = async (name) =>
      page
        .locator(".av-rail")
        .getByRole("button", { name, exact: true })
        .click();
    await navigate("Configuración");
    const zone = page.locator(".av-zone select");
    assert.match(
      await zone.locator("option:checked").innerText(),
      /America\/Mexico City/,
    );
    await zone.click();
    const zones = page.getByRole("listbox");
    await zones
      .getByRole("option", { name: "America/Bogota", exact: true })
      .click();
    assert.equal(await zone.inputValue(), "America/Bogota");
    await navigate("Ari");
    const composer = page.locator(".assistant-composer");
    const mic = composer.getByRole("button", { name: "Grabar instrucción" });
    await mic.waitFor();
    assert.equal(await page.getByText("Privacidad de voz").count(), 0);
    await mic.click();
    await button("Habilitar y grabar").waitFor();
    assert.deepEqual(voiceRequests, []);
    await mic.click();
    await button("Opciones del mensaje").click();
    assert.equal(await composer.getByLabel("Zona horaria IANA").count(), 0);
    assert.equal(
      await composer.getByLabel("Visibilidad de citas nuevas").inputValue(),
      "PRIVATE",
    );
    await button("Opciones del mensaje").click();
    const field = page.getByLabel("Instrucción en español");
    await field.fill("Agenda un taller");
    assert.equal(await mic.isDisabled(), true);
    await field.press("Shift+Enter");
    assert.equal(requests.length, 0);
    await field.press("End");
    await field.press("Enter");
    const confirm = button("Confirmar cita");
    await confirm.waitFor();
    assert.deepEqual(controls[0][0], {
      timeZone: "America/Bogota",
      visibility: "PRIVATE",
    });
    assert.equal(await field.inputValue(), "");
    assert.equal(
      await page.locator(".assistant-user-message").innerText(),
      "Agenda un taller",
    );
    assert.deepEqual(actions, []);
    await button("Editar mensaje").click();
    assert.equal(await field.inputValue(), "Agenda un taller");
    assert.equal(
      await field.evaluate((e) => e === document.activeElement),
      true,
    );
    assert.equal(await confirm.count(), 0);
    await field.fill("Agenda un taller a las diez");
    await button("Enviar mensaje").click();
    await confirm.waitFor();
    assert.equal(requests.length, 2);
    assert.deepEqual(actions, []);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 760 });
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
    }
    await field.fill("quise decir a las 14:30");
    await field.press("Enter");
    await page
      .getByText(
        "Actualicé el borrador. Revisa la fecha y la hora antes de confirmar.",
        { exact: true },
      )
      .waitFor();
    assert.deepEqual(actions, [{ action: "discard", proposalId: id }]);
    assert.match(requests.at(-1), /«Taller» el 2028-05-20 a las 14:30/);
    assert.deepEqual(controls.at(-1), [
      { timeZone: "America/Mexico_City", visibility: "PRIVATE" },
    ]);
    const before = loads;
    await Promise.all([
      page.waitForResponse(
        (r) => new URL(r.url()).pathname === "/api/v1/appointments/list",
      ),
      page.waitForResponse((r) =>
        new URL(r.url()).pathname.startsWith(
          "/api/v1/appointments/civil/range/",
        ),
      ),
      confirm.click(),
    ]);
    await page.getByText("Operación aplicada.", { exact: true }).waitFor();
    assert.deepEqual(actions, [
      { action: "discard", proposalId: id },
      { action: "confirm", proposalId: id },
    ]);
    assert.equal(await confirm.count(), 0);
    assert.ok(loads > before);
    await page.getByRole("button", { name: "Cerrar", exact: true }).click();
    assert.equal(await page.locator(".assistant-user-message").count(), 0);
    await navigate("Ari");
    const question = page.getByText("¿Qué deseas hacer con tu agenda?", {
      exact: true,
    });
    await field.fill("hola");
    await field.press("Enter");
    assert.equal(await field.inputValue(), "");
    await field.fill("sig");
    await question.waitFor();
    assert.equal(await field.inputValue(), "sig");
    await field.fill("");
    assert.equal(await question.isVisible(), true);
    assert.equal(
      await page.locator(".assistant-user-message").innerText(),
      "hola",
    );
    await field.fill("hola");
    await button("Enviar mensaje").click();
    await question.nth(1).waitFor();
    assert.equal(await field.inputValue(), "");
    assert.deepEqual(
      await page.locator(".assistant-user-message").allTextContents(),
      ["hola", "hola"],
    );
    assert.equal(
      await page
        .getByText("Pedí más información para entender el mensaje.")
        .count(),
      0,
    );
    assert.equal(new URL(page.url()).search, "?seccion=asistente");
    await navigate("Avisos");
    assert.equal(new URL(page.url()).search, "?seccion=avisos");
    const tabs = page.locator(".av-alerts .av-subnav");
    await tabs.getByText("Recordatorios", { exact: true }).click();
    assert.equal(await page.locator(".av-inbox").count(), 0);
    await page.locator(".av-reminder-feed").waitFor();
    assert.equal(await page.locator(".av-alerts input").count(), 0);
    await tabs.getByText("Notificaciones", { exact: true }).click();
    await page.getByText("Sin leer", { exact: true }).waitFor();
    await page.goBack();
    await field.waitFor();
    assert.equal(await question.count(), 2);
    await page.goForward();
    await page.locator('[data-page="alerts"]').waitFor();
    await page.reload();
    await mount();
    await page.locator('[data-ready="true"][data-page="alerts"]').waitFor();
    await navigate("Equipo");
    const team = page.locator(".av-requests");
    for (const name of ["Recibidas", "Enviadas", "Historial"])
      await team.getByRole("button", { name, exact: true }).click();
    assert.equal(
      await team
        .getByRole("button", {
          name: /Solicitar cambio|Rechazar solicitud|Retirar solicitud|Citas de equipo/,
        })
        .count(),
      0,
    );
    await team.getByRole("button", { name: "Colaboradores" }).click();
    await team.getByRole("button", { name: "Invitaciones" }).click();
    await team.getByLabel("Correo de la persona").waitFor();
    await team.getByRole("button", { name: "Aceptar invitación" }).click();
    await team.getByLabel("Código de invitación").waitFor();
    await team.getByRole("button", { name: "Personas", exact: true }).click();
    assert.equal(await team.locator("input").count(), 0);
    await navigate("Ari");
    await page.reload();
    await mount();
    await field.waitFor();
    assert.equal(await page.locator(".assistant-user-message").count(), 0);
    // Drive the real in-memory WAV recorder with synthetic samples only.
    await page.evaluate(() => {
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: {
          getUserMedia: async () => {
            const audio = new AudioContext({ sampleRate: 16000 });
            const stream = audio.createMediaStreamDestination();
            const tone = audio.createOscillator();
            tone.connect(stream);
            tone.start();
            const track = stream.stream.getAudioTracks()[0];
            window.syntheticTrack = track;
            const stop = track.stop.bind(track);
            track.stop = () => {
              stop();
              void audio.close();
            };
            await audio.resume();
            return stream.stream;
          },
        },
      });
      const original = AudioContext.prototype.createScriptProcessor;
      AudioContext.prototype.createScriptProcessor = function (...args) {
        const node = original.apply(this, args);
        node.addEventListener("audioprocess", (e) => {
          if (e.inputBuffer.getChannelData(0).some((n) => n !== 0))
            window.hasSamples = true;
        });
        return node;
      };
    });
    await mic.click();
    await button("Habilitar y grabar").click();
    await page.waitForFunction(() => window.hasSamples);
    await composer.getByRole("button", { name: "Terminar grabación" }).click();
    await page
      .getByRole("button", { name: "Interpretar transcripción" })
      .waitFor();
    assert.equal(
      await composer.locator("textarea").inputValue(),
      "Agenda taller",
    );
    assert.equal(
      await page.evaluate(() => window.syntheticTrack.readyState),
      "ended",
    );
    assert.equal(
      voiceRequests.filter((path) => path.endsWith("/transcribe/1")).length,
      1,
    );
    assert.equal(
      voiceRequests.some((path) => path.endsWith("/prepare")),
      false,
    );
    await composer.locator("textarea").fill("Agenda taller mañana");
    await composer
      .getByRole("button", { name: "Interpretar transcripción" })
      .click();
    await page.getByText("¿En qué lugar?", { exact: true }).waitFor();
    assert.match(
      await page.locator(".assistant-user-message").innerText(),
      /Agenda taller mañana$/,
    );
    await mic.click();
    await page.getByText("Micrófono activo").waitFor();
    await button("Cancelar audio").click();
    await page.waitForFunction(
      () => window.syntheticTrack.readyState === "ended",
    );
    assert.equal(
      voiceRequests.filter((path) => path.endsWith("/transcribe/1")).length,
      1,
    );
    assert.equal(await field.inputValue(), "");
    await page.evaluate(() => {
      window.hasSamples = false;
    });
    await mic.click();
    await page.waitForFunction(() => window.hasSamples);
    await composer.getByRole("button", { name: "Terminar grabación" }).click();
    const sendVoice = page.getByRole("button", {
      name: "Interpretar transcripción",
    });
    await sendVoice.waitFor();
    await composer.locator("textarea").fill(visitText);
    await sendVoice.click();
    const visit = page.getByRole("region", { name: "Completar cita con Ari" });
    await visit.getByText("¿A qué hora quieres ir?").waitFor();
    assert.equal(await visit.locator("h3").count(), 1);
    assert.match(await visit.innerText(), /Acta de nacimiento/);
    assert.match(await visit.innerText(), /Mañana · Registro público/);
    await visit.getByText("Editar datos").click();
    await visit.getByLabel("Lugar", { exact: true }).fill("Oficina central");
    await visit.getByText("Editar datos").click();
    await visit.getByText("10:00", { exact: true }).click();
    await visit.getByText("¿Cómo será la cita?").waitFor();
    await visit.getByText("Atrás").click();
    await visit.getByText("11:00", { exact: true }).click();
    await visit.getByText("Atrás").click();
    assert.match(await visit.innerText(), /Oficina central/);
    await visit.getByText("Editar datos").click();
    await visit.getByLabel("Lugar", { exact: true }).fill("Registro público");
    await visit.getByText("Editar datos").click();
    await visit.getByText("Otra hora").click();
    await visit.getByLabel("Hora de inicio").fill("11:15");
    await visit.getByText("Continuar").click();
    await visit.getByText("Presencial").click();
    await visit.getByLabel("Dirección").fill("Calle Azul 10");
    await visit.getByText("Continuar").click();
    assert.equal(corrected.length, 0);
    assert.equal(await page.locator(".assistant-confirm").count(), 0);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      320,
    );
    await visit.getByText("Preparar propuesta").click();
    await page.locator(".assistant-confirm").waitFor();
    assert.equal(corrected.length, 1);
    assert.equal(corrected[0].revision, 3);
    assert.equal(corrected[0].controls[0].visibility, "PRIVATE");
    assert.equal(
      corrected[0].text,
      "Crea una cita titulada «Acta de nacimiento» mañana a las 11:15, motivo: acta de nacimiento, lugar: Registro público, modalidad: presencial, dirección: Calle Azul 10",
    );
    assert.deepEqual(actions, [
      { action: "discard", proposalId: id },
      { action: "confirm", proposalId: id },
    ]);
    await button("Opciones del mensaje").click();
    await button("Desactivar voz").click();
    await button("Opciones del mensaje").click();
    await page.evaluate(() => {
      window.notices = [];
      Object.defineProperty(window, "SpeechSynthesisUtterance", {
        configurable: true,
        value: class {
          constructor(text) {
            this.text = text;
          }
        },
      });
      Object.defineProperty(window, "speechSynthesis", {
        configurable: true,
        value: {
          getVoices: () => [{ lang: "es-MX", localService: true }],
          cancel() {
            window.cancelledSpeech = (window.cancelledSpeech ?? 0) + 1;
          },
          speak(u) {
            window.notices.push(u.text);
            if (window.ariSyntheticTurnEndedAt !== undefined) {
              (window.ariResponseDelays ??= []).push(
                performance.now() - window.ariSyntheticTurnEndedAt,
              );
              delete window.ariSyntheticTurnEndedAt;
            }
            u.onstart?.();
            if (window.holdNextSpeech) {
              window.holdNextSpeech = false;
              window.lateEnd = u.onend;
            } else queueMicrotask(() => u.onend?.());
          },
        },
      });
      window.hasSamples = false;
    });
    await mic.click();
    const startCall = button("Iniciar llamada con Ari");
    await page.evaluate(() => {
      const device = navigator.mediaDevices;
      const original = device.getUserMedia;
      device.getUserMedia = async () => {
        device.getUserMedia = original;
        throw new DOMException("Denied", "NotAllowedError");
      };
    });
    await startCall.click();
    await page.getByText(/Permite el acceso al micrófono/).waitFor();
    assert.equal(await button("Finalizar llamada").count(), 0);
    await mic.click();
    await page.evaluate(() => {
      const device = navigator.mediaDevices;
      const original = device.getUserMedia;
      device.getUserMedia = async () => {
        device.getUserMedia = original;
        const stream = await original();
        window.silentTrack = stream.getAudioTracks()[0];
        window.silentTrack.enabled = false;
        return stream;
      };
    });
    // Access expired while the chat remained open. One click should renew
    // the same session and reach the live call without a page navigation.
    const beforeCall = voiceRequests.filter((p) =>
      p.endsWith("/configure"),
    ).length;
    expiredAccess = true;
    await startCall.click();
    await page.locator('[data-session="ACTIVE"]').waitFor();
    assert.equal(renewals, 1);
    assert.equal(
      voiceRequests.filter((p) => p.endsWith("/configure")).length,
      beforeCall + 1,
    );
    await page.waitForFunction(
      () =>
        window.silentTrack?.readyState === "ended" &&
        window.hasSamples &&
        window.syntheticTrack !== window.silentTrack,
      undefined,
      { timeout: 18000 },
    );
    await button("Finalizar llamada").click();
    await page.waitForFunction(
      () => window.syntheticTrack.readyState === "ended",
    );
    assert.equal(confirmationCount, 0);
    for (const [text, revision] of [
      [restaurant, 9],
      ["de la mañana", 12],
      ["desayuno", 13],
      ["presencial", 14],
      ["calle flores 10", 15],
    ])
      answers.push({
        status: "review_required",
        text,
        revision,
        confidence: 0.96,
      });
    await page.evaluate(() => {
      window.hasSamples = false;
    });
    await mic.click();
    await startCall.click();
    await page.waitForFunction(() => window.hasSamples);
    assert.equal(await page.locator(".assistant-composer").count(), 0);
    await page.waitForFunction(() =>
      document.querySelector("[data-turn=USER_SPEAKING]"),
    );
    await page.evaluate(() => {
      window.syntheticTrack.enabled = false;
    });
    const finishReply = async () => {
      const stop = button("Terminar respuesta");
      await stop.waitFor({ timeout: 6000 });
      await page.evaluate(() => {
        window.hasSamples = false;
        window.syntheticTrack.enabled = true;
      });
      await page.waitForFunction(() => window.hasSamples);
      await page.evaluate(() => {
        window.ariSyntheticTurnEndedAt = performance.now();
      });
      await stop.click();
    };
    for (const prompt of [
      "¿Por la mañana o por la noche?",
      "¿Para qué es la cita?",
      "¿Cómo será la cita?",
      "¿En qué dirección será?",
    ]) {
      await visit.getByText(prompt).waitFor({ timeout: 5000 });
      await finishReply();
    }
    await page.locator(".assistant-confirm").waitFor({ timeout: 5000 });
    assert.equal(
      corrected.at(-1).text,
      "Crea una cita titulada «Desayuno» mañana a las 10:00, motivo: desayuno, lugar: Restaurante, modalidad: presencial, dirección: Calle flores 10",
    );
    assert.equal(confirmationCount, 0);
    await finishReply();
    await page.getByText(/Repite «confirmo»/).waitFor();
    assert.equal(confirmationCount, 1);
    await finishReply();
    await page.getByText(/No lo entendí/).waitFor();
    assert.equal(confirmationCount, 2);
    assert.deepEqual(corrections, []);
    assert.equal(await button("Compartir una corrección con Ari").count(), 0);
    await button("Confirmar con voz").click();
    await finishReply();
    await page
      .locator('.assistant-proposal time[datetime="2028-05-20T11:00:00-05:00"]')
      .waitFor()
      .catch(async (error) => {
        const revision = corrected.at(-1)?.revision;
        const state = await page.locator(".assistant-conversation").innerText();
        throw new Error(
          `Expected revised card after ${confirmationCount} WAV confirmations and revision ${revision}. ${state}`,
          { cause: error },
        );
      });
    assert.equal(corrected.at(-1).revision, 16);
    assert.match(
      corrected.at(-1).text,
      /2028-05-20 a las 11:00, motivo: desayuno con Luis Pérez, lugar: Restaurante, modalidad: presencial, dirección: Calle Flores 10/,
    );
    assert.equal(confirmationCount, 3);
    await finishReply();
    await page.locator(".assistant-confirm").waitFor({ state: "detached" });
    assert.equal(confirmationCount, 4);
    assert.equal(answers.length, 0);
    // A short synthetic voice followed by silence ends the turn automatically.
    await page.evaluate(() => {
      const device = navigator.mediaDevices;
      const getStream = device.getUserMedia;
      device.getUserMedia = async () => {
        const stream = await getStream();
        const track = stream.getAudioTracks()[0];
        window.setTimeout(() => {
          track.enabled = false;
        }, 900);
        return stream;
      };
    });
    // Stay in the same call after saving. Muting must discard the active turn.
    await button("Finalizar llamada").waitFor();
    await page.waitForFunction(
      () => window.syntheticTrack.readyState === "live",
    );
    await button("Silenciar micrófono").click();
    await page.waitForFunction(
      () => window.syntheticTrack.readyState === "ended",
    );
    assert.equal(confirmationCount, 4);
    answers.push(
      {
        status: "review_required",
        text: "Abre la radio",
        revision: 19,
        confidence: 0.96,
      },
      {
        status: "review_required",
        text: "Consulta anterior",
        revision: 20,
        confidence: 0.96,
      },
      {
        status: "review_required",
        text: "Agenda taller",
        revision: 21,
        confidence: 0.96,
      },
    );
    await page.evaluate(() => {
      window.holdNextSpeech = true;
      // An adapter may deliver a late reply even after its AbortSignal fires.
      const original = window.fetch;
      window.fetch = (url, init) => {
        if (
          String(url).endsWith("/prepare") &&
          JSON.parse(init.body).text === "Consulta anterior"
        ) {
          window.fetch = original;
          window.oldSignal = init.signal;
          return new Promise((resolve) => {
            window.releaseReply = () =>
              resolve(
                Response.json({
                  status: "unsupported",
                  questions: ["Respuesta obsoleta"],
                }),
              );
          });
        }
        return original(url, init);
      };
    });
    await button("Reactivar micrófono").click();
    await page
      .getByText("Solo puedo ayudarte con tu agenda.", { exact: true })
      .first()
      .waitFor();
    // The assistant is still speaking. Send the second utterance on the same track.
    await page.waitForFunction(() => !!window.lateEnd);
    const cancellations = await page.evaluate(() => {
      const track = window.syntheticTrack;
      window.interruptTrack = track;
      track.enabled = true;
      setTimeout(() => {
        track.enabled = false;
      }, 900);
      return window.cancelledSpeech ?? 0;
    });
    await page.waitForFunction(
      (n) => window.cancelledSpeech > n,
      cancellations,
    );
    await page.evaluate(() => window.lateEnd());
    await page.waitForFunction(() => !!window.releaseReply);
    await page.evaluate(() => {
      const track = window.syntheticTrack;
      track.enabled = true;
      setTimeout(() => {
        track.enabled = false;
      }, 900);
    });
    await page.waitForFunction(() => window.oldSignal.aborted);
    await page.evaluate(() => window.releaseReply());
    await page
      .getByText("¿En qué lugar?", { exact: true })
      .waitFor({ timeout: 7000 });
    assert.equal(
      await page.evaluate(
        () => window.interruptTrack === window.syntheticTrack,
      ),
      true,
    );
    assert.equal(await page.getByText("Respuesta obsoleta").count(), 0);
    assert.equal(automaticallyPrepared, 1);
    await button("Finalizar llamada").click();
    assert.equal(confirmationCount, 4);
    assert.equal(
      await page.evaluate(() => window.syntheticTrack.readyState),
      "ended",
    );
    assert.equal(await button("Finalizar llamada").count(), 0);
    assert.equal(
      voiceRequests.filter((path) => path.endsWith("/click")).length,
      0,
    );
    const spoken = await page.evaluate(() => window.notices.join(" "));
    assert.match(spoken, /¿Confirmas la cita\?/);
    assert.doesNotMatch(spoken, /\bconfirmo\b|guarda esta cita/i);
    assert.doesNotMatch(spoken, /flores|desayuno|restaurante/i);
    const turnToResponse = await page.evaluate(() => window.ariResponseDelays);
    assert.ok(turnToResponse.length >= 3);
    t.diagnostic(
      "Simulated WAV turn stop to local reply start (ms): " +
        turnToResponse.map((ms) => Math.round(ms)).join(", "),
    );
    await button("Opciones del mensaje").click();
    await button("Activar aprendizaje").click();
    await button("Pausar aprendizaje").waitFor();
    assert.equal(learningEnabled, true);
    await button("Borrar aprendizaje").click();
    await button("Sí, borrar aprendizaje").click();
    await button("Activar aprendizaje").waitFor();
    assert.equal(learningEnabled, false);
  } finally {
    await browser.close();
  }
});

test("T01–T05, T11, T14, T16, T17: ten automatic turns on one stream with matching speech", async () => {
  const drive = require("./fixtures/ari-call.cjs");
  let configured = 0,
    heard = 0;
  const handled = new Set();
  await drive({
    count: 10,
    configure: ({ handsFree }) => {
      assert.equal(handsFree, true);
      configured++;
      return { status: "configured", revision: 1 };
    },
    transcribe: (wav, revision) => {
      assert.equal(revision, 1);
      assert.equal(wav.toString("ascii", 0, 4), "RIFF");
      heard++;
      return {
        status: "review_required",
        text: heard === 1 ? "Hola" : "Agenda taller",
        revision: heard * 2,
      };
    },
    prepare: ({ revision, text }) => {
      assert.equal(text, heard === 1 ? "Hola" : "Agenda taller");
      assert.equal(handled.has(revision), false);
      handled.add(revision);
      return {
        status: "clarification_required",
        questions: [
          heard === 1 ? "¿Qué deseas hacer con tu agenda?" : "¿En qué lugar?",
        ],
        transcriptRevision: revision + 1,
      };
    },
  });
  assert.equal(configured, 1);
  assert.equal(heard, 10);
  assert.equal(handled.size, 10);
});

test("T10: repeated failed, empty and uncertain captures stay silent and recover automatically", async () => {
  const drive = require("./fixtures/ari-call.cjs");
  const failure = "Falló el reconocimiento de voz. Sigo escuchando.";
  const repeat = "Sigo escuchando. ¿Puedes repetir la frase?";
  const uncertain = {
    status: "review_required",
    revision: 3,
    text: "una cita",
    confidence: 0.32,
  };
  const results = [
    { status: "unavailable" },
    { status: "invalid" },
    { status: "invalid" },
    { status: "stale" },
    { status: "review_required", revision: 2, text: " " },
    uncertain,
    uncertain,
    { status: "review_required", revision: 4, text: "Hola", confidence: 0.79 },
  ];
  let captures = 0;
  await drive({
    count: 1,
    recover: [failure, "", "", "", "", repeat, repeat],
    configure: () => ({ status: "configured", revision: 1 }),
    transcribe: () => results[captures++],
    prepare: () => ({
      status: "clarification_required",
      questions: ["¿Qué deseas hacer con tu agenda?"],
      transcriptRevision: 5,
    }),
  });
  assert.equal(captures, results.length);
});

test("T10: when streaming fails, only the next utterance uses WAV without replay", async () => {
  const drive = require("./fixtures/ari-call.cjs");
  let starts = 0;
  let channel = 0;
  let wav = 0;
  const messages = [];
  const query = "consulta mis citas de mañana";
  const done = Promise.withResolvers();
  await drive({
    count: 2,
    recover: ["Falló el reconocimiento de voz. Sigo escuchando."],
    configure: () => ({ status: "configured", revision: ++channel }),
    streamEveryTurn: true,
    stream: (body) => {
      if ("revision" in body) {
        starts++;
        if (starts > 1) return done.promise;
      }
      if (starts < 2) return { status: "unavailable" };
      if (body.action === "finish")
        done.resolve({
          status: "review_required",
          text: query,
          confidence: 0.37,
          revision: 4,
        });
      return { status: "ready", text: "consulta mi citas de mañana" };
    },
    transcribe: (_wav, revision) => {
      assert.equal(revision, 2);
      wav++;
      return { status: "review_required", revision: 2, text: "Hola" };
    },
    prepare: ({ text, revision }) => {
      messages.push(text);
      return {
        status: "clarification_required",
        questions: [
          revision === 2
            ? "¿Qué deseas hacer con tu agenda?"
            : "¿Puedes aclarar el intervalo?",
        ],
        transcriptRevision: revision + 1,
      };
    },
  });
  assert.deepEqual(messages, ["Hola", query]);
  assert.equal(starts, 2);
  assert.equal(channel, 2);
  assert.equal(wav, 1);
});

test("an interruption replaces the busy recognition channel and ignores the late reply", async () => {
  const drive = require("./fixtures/ari-call.cjs");
  const obsolete = Promise.withResolvers();
  const revisions = [];
  let channel = 0,
    prepared = 0;
  let pending;
  await drive({
    count: 1,
    interruptFirst: true,
    streamEveryTurn: true,
    configure: ({ handsFree }) => {
      assert.equal(handsFree, true);
      return { status: "configured", revision: ++channel };
    },
    stream: (body) => {
      if ("revision" in body) {
        revisions.push(body.revision);
        pending = Promise.withResolvers();
        return pending.promise;
      }
      if (body.action === "finish")
        pending.resolve({
          status: "review_required",
          text: "Hola",
          revision: 2,
        });
      return { status: "ready" };
    },
    transcribe: () => assert.fail("must keep streaming"),
    prepare: () => {
      if (++prepared === 1) return obsolete.promise;
      obsolete.resolve({
        status: "clarification_required",
        questions: ["Respuesta anterior"],
      });
      return {
        status: "clarification_required",
        questions: ["¿Qué deseas hacer con tu agenda?"],
      };
    },
  });
  assert.equal(prepared, 2);
  assert.deepEqual(revisions, [1, 2]);
});
