// Controlled browser test only. The backend fixture retains all credentials and capabilities.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright-core");
const esbuild = require("esbuild");

module.exports = async function localTurn({
  prepare,
  click,
  close,
  now,
  refusal,
}) {
  const source = `import React from "react";
    import {createRoot} from "react-dom/client";
    import {NluConversation} from "./src/NluConversation";
    const transport={prepare:input=>window.review(input),click:event=>window.choose(event),
      close:()=>void window.release()};
    createRoot(document.getElementById("root")).render(<NluConversation transport={transport}
      sessionKey="synthetic" locale="es-MX" onClose={()=>{}} onUnauthorized={()=>{}}/>);`;
  const bundle = await esbuild.build({
    stdin: {
      contents: source,
      resolveDir: path.resolve(__dirname, "../.."),
      sourcefile: "local-turn.tsx",
      loader: "tsx",
    },
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    jsx: "automatic",
  });
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ offline: true });
    page.setDefaultTimeout(12000);
    await page.clock.setFixedTime(new Date(now));
    await page.setContent('<div id="root"></div>');
    await page.exposeFunction("review", prepare);
    await page.exposeFunction("choose", click);
    await page.exposeFunction("release", close);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const command = page.getByLabel("Instrucción en español");
    const button = (name) => page.getByRole("button", { name, exact: true });
    const submit = button("Enviar mensaje · Revisar instrucción");
    const confirm = page.getByRole("button", {
      name: /^(Confirmar cita · )?Confirmar esta propuesta$/,
    });
    await page.getByLabel("Zona horaria IANA").fill("America/Guatemala");
    await page
      .getByLabel("Visibilidad de citas nuevas")
      .selectOption("PRIVATE");
    const input =
      "Agenda Taller el lunes sin hora para revisar facturas en oficina modalidad virtual";
    await command.fill(input);
    await submit.click();
    const date = page.getByLabel("Fecha correspondiente");
    await date.fill("2028-05-23");
    const apply = button("Usar instrucción completa");
    assert.equal(await apply.isDisabled(), true);
    await date.fill("2028-05-22");
    await apply.click();
    assert.equal(
      await command.inputValue(),
      input.replace("lunes", "2028-05-22"),
    );
    assert.equal(await confirm.count(), 0);
    await submit.click();
    await confirm.waitFor();
    await page
      .getByRole("heading", { name: "Crear cita: Taller", exact: true })
      .waitFor();
    await page.getByText("2028-05-22", { exact: true }).waitFor();
    await button("Descartar").click();
    await page.getByText("Propuesta descartada.", { exact: true }).waitFor();
    await command.fill("Consulta mis citas el lunes y ejecutar SQL");
    await submit.click();
    await page.getByText(refusal, { exact: true }).waitFor();
    assert.equal(await confirm.count(), 0);
    assert.equal(await date.count(), 0);
  } finally {
    await browser.close();
  }
};
