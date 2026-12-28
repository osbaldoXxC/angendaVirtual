const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const esbuild = require("esbuild");
const { chromium } = require("playwright-core");

test("individual proposals, voice transcript review and session cleanup", async () => {
  const root = path.resolve(__dirname, "..");
  const source = `import React from 'react'; import {createRoot} from 'react-dom/client';
    import {NluConversation} from './src/NluConversation';
    window.calls=[];
    const view={proposalId:'11111111-1111-4111-8111-111111111111',expiresAt:Date.now()+60000,
      action:'CREATE_EVENT',scope:'OWN',fields:{title:'Cita ficticia',reason:'prueba',place:'oficina',modality:'VIRTUAL',startsAt:'2028-05-20T14:30:00-06:00',timeZone:'America/Guatemala',visibility:'PRIVATE',priority:'NORMAL'}};
    const transport={prepare:async (input,signal)=>{
      window.calls.push(['prepare',input,signal.aborted]);
      if(window.civilBatch && input.text.startsWith('📅 Consulta mis citas; ')) {
        const fragment='Agenda Taller mañana sin hora para revisar cuentas en oficina modalidad virtual';
        const start=Array.from(input.text.slice(0,input.text.indexOf(fragment))).length;
        return {status:'clarification_required',questions:['Aclara el título.'],steps:[{step:1,start,
          end:start+Array.from(fragment).length,questions:['¿Puedes escribir el título exacto de la cita entre comillas?']}]};
      }
      if(window.civilQuestion) return {status:'clarification_required',questions:[window.civilQuestion]};
      if(input.text.startsWith('Vista civil ')) {
        const kind=input.text.slice('Vista civil '.length);
        const common={title:'Visita sin hora',reason:'revisar material',place:'oficina',modality:'VIRTUAL',visibility:'PRIVATE',priority:'NORMAL'};
        const fields=kind==='all' || kind==='free' || kind==='bad-end' || kind==='missing-busy'
          ? {...common,type:'ALL_DAY',startDate:'2028-05-20',endDate:kind==='bad-end'?'2028-05-20':'2028-05-23',
             ...(kind==='missing-busy'?{}:{busy:kind!=='free'})}
          : {...common,type:'DATE_ONLY',startDate:kind==='bad-date'?'2028-02-30':'2028-05-20',
             ...(kind==='mixed'?{startsAt:'2028-05-20T10:00:00Z'}:{}),...(kind==='extra'?{busy:false}:{})};
        return {status:'review',views:[{proposalId:view.proposalId,expiresAt:view.expiresAt,action:'CREATE_EVENT',
          scope:kind==='delegated'?'DELEGATED':'OWN',fields}]};
      }
      if(input.text.startsWith('📅 Consulta mis citas; Cancela la cita; Completa la cita')) {
        const at=value=>Array.from(input.text.slice(0,input.text.indexOf(value))).length;
        const start=at('Cancela la cita'), end=at('Completa la cita');
        const steps=[{step:1,start,end:start+Array.from('Cancela la cita').length,questions:['¿Cuál cancelas?']},
          {step:2,start:end,end:end+Array.from('Completa la cita').length,questions:['¿Cuál completas?']}];
        if(window.invalidSteps==='overlap') steps[1].start=steps[0].end-1;
        if(window.invalidSteps==='duplicate') steps[1].step=steps[0].step;
        if(window.invalidSteps==='outside') steps[1].end=999;
        return {status:'clarification_required',questions:['Aclara los tramos.'],steps};
      }
      if(['Consulta mis citas con prioridad alta','Busca mis citas tituladas «Archivo»','¿Tengo citas con el título «Visita»?'].includes(input.text))
        return {status:'clarification_required',questions:['¿Qué día quieres consultar?']};
      if(input.text==='Consulta mis citas de hoy tituladas «Archivo» con prioridad alta')
        return {status:'review',views:[],answers:[{step:0,date:'2028-05-20',timeZone:'America/Guatemala',
          titleText:'Archivo',priority:'HIGH',partial:true,items:[]}]};
      if(window.forceClarification || ['Agenda una cita','Agenda «Revisión» mañana a las 14:30','Consulta mis citas','¿Qué tengo agendado?','¿Cuáles son mis citas?','Cancela la cita','Agenda una cita; cancela la cita','Marca como realizada la cita','Completa la cita'].includes(input.text) || input.text.startsWith('crea una cita titulada'))
        return {status:'clarification_required',questions:['Faltan datos.']};
      if(input.text.startsWith('Consulta disponibilidad')) return {status:'review',views:[],answers:[{
        step:0,date:'2028-05-20',timeZone:'America/Guatemala',partial:true,allDayBusy:false,
        intervals:[{startsAt:'2028-05-20T20:30:00Z',endsAt:'2028-05-20T21:30:00Z'}]}]};
      if(input.text==='Consulta mi rango') return {status:'review',views:[],answers:[{
        step:0,date:'2028-05-20',throughDate:'2028-05-22',timeZone:'America/Guatemala',partial:true,
        items:[{kind:'TIMED',title:'Visita de rango',startsAt:'2028-05-21T02:30:00Z'},
          {kind:'DATE_ONLY',title:'Fecha de rango',startDate:'2028-05-21',endDate:'2028-05-22'},
          {kind:'ALL_DAY',title:'Todo el rango',startDate:'2028-05-20',endDate:'2028-05-23'}]}]};
      if(input.text.startsWith('Consulta mis citas')) return {status:'review',views:[],answers:[{
        step:0,date:'2028-05-20',timeZone:'America/Guatemala',partial:true,
        items:[{kind:'TIMED',title:'Consulta ficticia',startsAt:'2028-05-20T20:30:00Z'},
          {kind:'DATE_ONLY',title:'Recordatorio de prueba',startDate:'2028-05-20'}]}]};
      if(input.text.startsWith('Cancela')) return {status:'review',views:[{proposalId:view.proposalId,expiresAt:view.expiresAt,action:'CANCEL_EVENT',scope:'OWN',title:'Visita ficticia',startsAt:view.fields.startsAt,timeZone:view.fields.timeZone}]};
      if(input.text.startsWith('Completa') || input.text.startsWith('Marca como realizada')) return {status:'review',views:[{
        proposalId:view.proposalId,expiresAt:view.expiresAt,step:0,action:input.text.includes('desconocida')?'UNKNOWN':'COMPLETE_EVENT',
        scope:input.text.includes('delegada')?'DELEGATED':'OWN',title:'Visita de prueba',startsAt:view.fields.startsAt,timeZone:view.fields.timeZone}]};
      if(input.text.includes('delegada')) return {status:'review',views:[{...view,scope:'DELEGATED',fields:{...view.fields,visibility:'SHARED'}}]};
      return {status:'review',views:[view]};
    },
      click:async (event)=>{window.calls.push(['click',event]);if(window.completing)return {status:window.replaying?'replayed':'completed'};return event.action==='confirm' ? {status:'overlap',confirmationToken:'a'.repeat(64)} : {status:event.action==='discard'?'discarded':'created'}},
      voice:{
        configure:async (settings,signal)=>{
          window.calls.push(['privacy',settings,signal.aborted]);
          return window.denyVoice ? {status:'unavailable'} : {status:'configured',revision:13};
        },
        transcribe:async (wav,signal,privacyRevision)=>{
          if(privacyRevision!==13) throw Error("Missing privacy revision");
          const buffer=await wav.arrayBuffer();
          const bytes=new DataView(buffer);
          const tag=offset=>String.fromCharCode(...new Uint8Array(buffer,offset,4));
          window.calls.push(['wav',wav.type,wav.size,bytes.getUint32(24,true),bytes.getUint16(22,true),
            bytes.getUint32(40,true),signal.aborted,[tag(0),tag(8),tag(12),tag(36)],
            bytes.getUint16(20,true),bytes.getUint16(34,true)]);
          if(window.failTranscription) throw Error('Synthetic transcription failure');
          if(window.holdVoiceReply){
            const delivery=Promise.withResolvers();
            window.pendingVoiceReply={signal,release:delivery.resolve};
            await delivery.promise;
            window.lateVoiceDelivered=true;
            return {status:'review_required',text:'Transcripción ficticia fuera de ámbito',revision:7};
          }
          return {status:'review_required',text:window.civilTitleVoice?'  Agenda Taller mañana sin hora para revisar cuentas en oficina modalidad virtual  ':window.multiVoice?'  📅 Consulta mis citas; Cancela la cita; Completa la cita  ':'Cancela la cita equivocada',revision:7};
        },
        prepare:async(input)=>{window.calls.push(['voice.prepare',input]);
          if(window.civilTitleVoice && input.revision===7) return {status:'clarification_required',
            questions:['¿Puedes escribir el título exacto de la cita entre comillas?'],transcriptRevision:8};
          if(window.multiVoice && input.revision===7) {
            const at=value=>Array.from(input.text.slice(0,input.text.indexOf(value))).length;
            const first=at('Cancela la cita'), second=at('Completa la cita');
            return {status:'clarification_required',questions:['Aclara los tramos.'],transcriptRevision:8,
              steps:[{step:1,start:first,end:first+Array.from('Cancela la cita').length,questions:['¿Cuál cancelas?']},
                {step:2,start:second,end:second+Array.from('Completa la cita').length,questions:['¿Cuál completas?']}]};
          }
          if(input.revision===7) return {status:'clarification_required',questions:['¿Cuál cita?'],transcriptRevision:8};
          return {status:'review',views:[{
          proposalId:view.proposalId,expiresAt:view.expiresAt,action:'CANCEL_EVENT',scope:'OWN',
          title:'Visita por voz',startsAt:view.fields.startsAt,timeZone:view.fields.timeZone}]}},
        click:async(event)=>{window.calls.push(['voice.click',event]);return {status:'applied'}},
      },
      close:()=>window.calls.push(['close'])};
    const root=createRoot(document.getElementById('root'));
    window.mount=(session,locale='es-MX')=>root.render(<NluConversation transport={transport} sessionKey={session} locale={locale} onClose={()=>{}} onUnauthorized={()=>{}}/>);
    window.mount('session-a');`;
  const bundle = await esbuild.build({
    stdin: {
      contents: source,
      resolveDir: root,
      sourcefile: "fixture.tsx",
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
    const page = await browser.newPage();
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const command = page.getByLabel("Instrucción en español");
    const prepare = page.getByRole("button", { name: "Revisar instrucción" });
    const apply = page.getByRole("button", {
      name: "Usar instrucción completa",
    });
    const modality = page.getByRole("combobox", {
      name: "Modalidad",
      exact: true,
    });
    const draftReason = page.getByRole("textbox", {
      name: "Motivo",
      exact: true,
    });
    const draftPlace = page.getByRole("textbox", {
      name: "Lugar",
      exact: true,
    });
    const draftAddress = page.getByRole("textbox", {
      name: "Dirección",
      exact: true,
    });
    const titleQuestion =
      "¿Puedes escribir el título exacto de la cita entre comillas?";
    const bareCivil =
      "  Agenda Taller mañana sin hora para revisar cuentas en oficina modalidad virtual  ";
    await page.evaluate((value) => {
      window.civilQuestion = value;
    }, "Otra pregunta.");
    await command.fill(bareCivil);
    await prepare.click();
    await page.getByText("Otra pregunta.").waitFor();
    assert.equal(
      await page
        .getByRole("group", { name: "Revisa el título exacto" })
        .count(),
      0,
    );
    await page.evaluate((value) => {
      window.civilQuestion = value;
    }, titleQuestion);
    for (const invalid of [
      "Agenda Taller mañana a las 10:00 para revisar cuentas en oficina modalidad virtual",
      "Agenda «Taller» mañana sin hora para revisar cuentas en oficina modalidad virtual",
      "Agenda Taller mañana sin hora para revisar cuentas en oficina modalidad virtual; cancela otra",
      "Agenda Taller el 2028-02-30 sin hora para revisar cuentas en oficina modalidad virtual",
    ]) {
      await command.fill(invalid);
      await prepare.click();
      await page.getByText(titleQuestion).waitFor();
      assert.equal(
        await page
          .getByRole("group", { name: "Revisa el título exacto" })
          .count(),
        0,
        invalid,
      );
    }
    await command.fill(bareCivil);
    await prepare.click();
    const titleForm = page.getByRole("group", {
      name: "Revisa el título exacto",
    });
    await titleForm.waitFor();
    const editableTitle = titleForm.getByLabel("Título exacto");
    assert.equal(await editableTitle.inputValue(), "Taller");
    for (const invalid of [
      "",
      " título",
      "título ",
      "título; otro",
      "título “otro”",
      "x".repeat(500),
    ]) {
      await editableTitle.fill(invalid);
      assert.equal(
        await titleForm
          .getByRole("button", { name: "Usar instrucción completa" })
          .isDisabled(),
        true,
        invalid,
      );
    }
    await editableTitle.fill("📅 Taller práctico");
    const revised =
      "  Agenda «📅 Taller práctico» mañana sin hora para revisar cuentas en oficina modalidad virtual  ";
    await titleForm.getByText(revised, { exact: true }).waitFor();
    const beforeTitleCorrection = await page.evaluate(
      () => window.calls.filter((c) => c[0] === "prepare").length,
    );
    await titleForm
      .getByRole("button", { name: "Usar instrucción completa" })
      .click();
    assert.equal(await command.inputValue(), revised);
    assert.equal(
      await page.evaluate(
        () => window.calls.filter((c) => c[0] === "prepare").length,
      ),
      beforeTitleCorrection,
    );
    await command.fill(
      "Agenda Taller del 2028-02-28 al 2028-02-29 inclusive todo el día libre para revisar cuentas en oficina modalidad virtual",
    );
    await prepare.click();
    await page
      .getByRole("group", { name: "Revisa el título exacto" })
      .waitFor();
    await page
      .getByRole("group", { name: "Revisa el título exacto" })
      .getByRole("button", { name: "Usar instrucción completa" })
      .click();
    assert.equal(
      await command.inputValue(),
      "Agenda «Taller» del 2028-02-28 al 2028-02-29 inclusive todo el día libre para revisar cuentas en oficina modalidad virtual",
    );
    await page.evaluate(() => {
      window.civilQuestion = undefined;
      window.civilBatch = true;
    });
    const civilFragment =
      "Agenda Taller mañana sin hora para revisar cuentas en oficina modalidad virtual";
    const civilBatch =
      "📅 Consulta mis citas; " + civilFragment + "; Completa la cita";
    await command.fill(civilBatch);
    await prepare.click();
    const titleStep = page.getByRole("article").filter({
      has: page.getByRole("heading", { name: "Instrucción 2", exact: true }),
    });
    await titleStep
      .getByRole("group", { name: "Revisa el título exacto" })
      .waitFor();
    const beforeBatchTitle = await page.evaluate(
      () => window.calls.filter((c) => c[0] === "prepare").length,
    );
    await titleStep
      .getByRole("button", { name: "Usar instrucción completa" })
      .click();
    await page
      .getByRole("button", { name: "Aplicar cambios al mensaje" })
      .click();
    assert.equal(
      await command.inputValue(),
      civilBatch.replace("Agenda Taller", "Agenda «Taller»"),
    );
    assert.equal(
      await page.evaluate(
        () => window.calls.filter((c) => c[0] === "prepare").length,
      ),
      beforeBatchTitle,
    );
    await page.evaluate(() => {
      window.civilBatch = false;
      window.calls = [];
    });
    await command.fill("Vista civil date");
    await page
      .getByLabel("Visibilidad de citas nuevas")
      .selectOption("PRIVATE");
    await prepare.click();
    await page
      .getByRole("heading", { name: "Crear cita: Visita sin hora" })
      .waitFor();
    assert.deepEqual(
      await page.evaluate(
        () => window.calls.filter((c) => c[0] === "prepare").at(-1)[1].controls,
      ),
      Array(5).fill({ visibility: "PRIVATE" }),
    );
    await page.getByText("Sin hora", { exact: true }).waitFor();
    await page.getByText("2028-05-20", { exact: true }).waitFor();
    assert.equal(
      await page.getByText("Zona horaria IANA", { exact: true }).count(),
      1,
    );
    assert.equal(
      await page
        .locator("article")
        .getByText("Zona horaria IANA", { exact: true })
        .count(),
      0,
    );
    assert.equal(
      await page.evaluate(
        () => window.calls.filter((c) => c[0] === "click").length,
      ),
      0,
    );
    await page.getByRole("button", { name: "Descartar", exact: true }).click();
    await page.getByText("Propuesta descartada.").waitFor();
    await page.getByLabel("Visibilidad de citas nuevas").selectOption("");
    assert.deepEqual(
      await page.evaluate(() =>
        window.calls.filter((c) => c[0] === "click").map((c) => c[1].action),
      ),
      ["discard"],
    );
    await page.evaluate(() => {
      window.calls = [];
    });
    for (const [kind, label] of [
      ["all", "Ocupado"],
      ["free", "Libre"],
    ]) {
      await command.fill("Vista civil " + kind);
      await prepare.click();
      await page.getByText("Día completo", { exact: true }).waitFor();
      await page.getByText("Día de fin excluido", { exact: true }).waitFor();
      await page.getByText("2028-05-23", { exact: true }).waitFor();
      await page.getByText(label, { exact: true }).waitFor();
      await page.evaluate(() => window.mount("session-a", "en-US"));
      await page.getByText("Exclusive end date", { exact: true }).waitFor();
      await page
        .getByText(kind === "all" ? "Busy" : "Free", { exact: true })
        .waitFor();
      await page.evaluate(() => window.mount("session-a"));
      await page.getByText("Día completo", { exact: true }).waitFor();
    }
    for (const kind of [
      "mixed",
      "bad-date",
      "bad-end",
      "missing-busy",
      "extra",
      "delegated",
    ]) {
      await command.fill("Vista civil " + kind);
      await prepare.click();
      await page
        .getByText("No se pudo completar la solicitud. Inténtalo de nuevo.")
        .waitFor();
      assert.equal(
        await page
          .getByRole("button", { name: "Confirmar esta propuesta" })
          .count(),
        0,
        kind,
      );
      assert.equal(
        await page
          .getByRole("button", { name: "Descartar", exact: true })
          .count(),
        0,
        kind,
      );
    }
    const multiple = "📅 Consulta mis citas; Cancela la cita; Completa la cita";
    await command.fill(multiple);
    await prepare.click();
    await page
      .getByRole("heading", { name: "Instrucción 2", exact: true })
      .waitFor();
    await page.getByText("¿Cuál cancelas?").waitFor();
    await page.getByText("¿Cuál completas?").waitFor();
    assert.equal(
      await page.locator("mark").nth(0).innerText(),
      "Cancela la cita",
    );
    assert.equal(
      await page.locator("mark").nth(1).innerText(),
      "Completa la cita",
    );
    assert.equal(await page.getByText("Aclara los tramos.").count(), 0);
    const editableStep = page.getByLabel("Editar instrucción 3");
    assert.equal(await editableStep.getAttribute("maxlength"), "1024");
    await editableStep.fill("Completa\notra");
    assert.equal(
      await page
        .getByRole("button", { name: "Aplicar cambios al mensaje" })
        .isDisabled(),
      true,
    );
    await editableStep.fill("a".repeat(510));
    assert.equal(
      await page
        .getByRole("button", { name: "Aplicar cambios al mensaje" })
        .isDisabled(),
      true,
    );
    const firstStep = page.getByRole("article").filter({
      has: page.getByRole("heading", { name: "Instrucción 2", exact: true }),
    });
    await firstStep.getByLabel("Título exacto").fill("Faro");
    await firstStep
      .getByRole("button", { name: "Usar instrucción completa" })
      .click();
    await page
      .getByLabel("Editar instrucción 3")
      .fill("Completa la cita «Brújula»");
    const beforeMulti = await page.evaluate(
      () => window.calls.filter((c) => c[0] === "prepare").length,
    );
    await page
      .getByRole("button", { name: "Aplicar cambios al mensaje" })
      .click();
    assert.equal(
      await command.inputValue(),
      "📅 Consulta mis citas; Cancela la cita «Faro»; Completa la cita «Brújula»",
    );
    assert.equal(
      await page.evaluate(
        () => window.calls.filter((c) => c[0] === "prepare").length,
      ),
      beforeMulti,
    );
    assert.equal(
      await page.evaluate(
        () => window.calls.filter((c) => c[0] === "click").length,
      ),
      0,
    );
    for (const invalid of ["overlap", "duplicate", "outside"]) {
      await page.evaluate((value) => {
        window.invalidSteps = value;
      }, invalid);
      await command.fill(multiple);
      await prepare.click();
      await page.getByText("Aclara los tramos.").waitFor();
      assert.equal(
        await page
          .getByRole("button", { name: "Aplicar cambios al mensaje" })
          .count(),
        0,
      );
      assert.equal(await command.inputValue(), multiple);
    }
    await page.evaluate(() => {
      window.invalidSteps = undefined;
    });
    await command.fill("Agenda una cita; cancela la cita");
    await prepare.click();
    await page.getByText("Faltan datos.").waitFor();
    assert.equal(await apply.count(), 0);
    await command.fill("Agenda una cita");
    await prepare.click();
    await page.getByLabel("Título", { exact: true }).fill("Revisión");
    await page.getByLabel("Fecha (AAAA-MM-DD)").fill("2028-02-29");
    await page.getByLabel("Hora", { exact: true }).fill("14:30");
    await draftReason.fill("informe");
    await draftPlace.fill("oficina");
    await modality.selectOption("presencial");
    assert.equal(
      await apply.isEnabled(),
      true,
      "A presencial visit may have no known address",
    );
    await draftAddress.fill("calle Pino 12");
    const beforeApply = await page.evaluate(
      () => window.calls.filter((c) => c[0] === "prepare").length,
    );
    await apply.click();
    assert.equal(
      await command.inputValue(),
      "Agenda una cita titulada «Revisión» el 2028-02-29 a las 14:30, motivo: informe, lugar: oficina, modalidad: presencial, dirección: calle Pino 12",
    );
    assert.equal(
      await page.evaluate(
        () => window.calls.filter((c) => c[0] === "prepare").length,
      ),
      beforeApply,
    );
    assert.equal(await page.locator("article").count(), 0);
    await command.fill("Agenda «Revisión» mañana a las 14:30");
    await prepare.click();
    await draftReason.fill("informe");
    assert.equal(await page.getByLabel("Título", { exact: true }).count(), 0);
    assert.equal(await page.getByLabel("Fecha (AAAA-MM-DD)").count(), 0);
    assert.equal(await page.getByLabel("Hora", { exact: true }).count(), 0);
    await draftPlace.fill("oficina");
    await modality.selectOption("virtual");
    await apply.click();
    assert.equal(
      await command.inputValue(),
      "Agenda «Revisión» mañana a las 14:30, motivo: informe, lugar: oficina, modalidad: virtual",
    );
    const base =
      "crea una cita titulada revisión mañana a las tres y media de la tarde";
    await command.fill(base);
    await prepare.click();
    assert.equal(await page.getByLabel("Título", { exact: true }).count(), 0);
    assert.equal(await page.getByLabel("Fecha (AAAA-MM-DD)").count(), 0);
    assert.equal(await page.getByLabel("Hora", { exact: true }).count(), 0);
    await draftReason.fill("revisar facturas");
    await draftPlace.fill("oficina");
    await modality.selectOption("presencial");
    assert.equal(await apply.isDisabled(), true);
    await draftAddress.fill("calle pino 12");
    const beforeDictation = await page.evaluate(
      () => window.calls.filter((c) => c[0] === "prepare").length,
    );
    await apply.click();
    assert.equal(
      await command.inputValue(),
      base +
        " para revisar facturas en oficina modalidad presencial dirección calle pino 12",
    );
    assert.equal(
      await page.evaluate(
        () => window.calls.filter((c) => c[0] === "prepare").length,
      ),
      beforeDictation,
    );
    assert.equal(
      await page.evaluate(
        () => window.calls.filter((c) => c[0] === "click").length,
      ),
      0,
    );
    for (const suffix of [
      " para revisar facturas",
      " para revisar facturas en oficina",
      " en oficina",
    ]) {
      await command.fill(base + suffix);
      await prepare.click();
      if (suffix === " en oficina") await draftReason.fill("revisar facturas");
      else assert.equal(await draftReason.count(), 0);
      if (!suffix.includes(" en oficina")) await draftPlace.fill("oficina");
      else assert.equal(await draftPlace.count(), 0);
      await modality.selectOption("virtual");
      await page
        .getByText(
          base + " para revisar facturas en oficina modalidad virtual",
          { exact: true },
        )
        .waitFor();
      await apply.click();
      assert.equal(
        await command.inputValue(),
        base + " para revisar facturas en oficina modalidad virtual",
      );
    }
    for (const invalid of [
      base + " para revisar facturas y cancela la cita",
      base + " para revisar facturas no en oficina",
      base + " para revisar facturas o cuentas",
      base + " para revisar facturas corrige la hora",
      base + " modalidad virtual",
      "crea una cita titulada revisión mañana a las tres para revisar facturas",
      "crea una cita titulada revisión mañana a las doce de la manana",
      "crea una cita titulada revisión mañana a las doce de la mañana",
      "crea una cita titulada revisión mañana a las tres de la noche",
    ]) {
      await command.fill(invalid);
      await prepare.click();
      await page.getByText("Faltan datos.").waitFor();
      assert.equal(await apply.count(), 0, invalid);
    }
    for (const [source, completed] of [
      ["¿Qué tengo agendado?", "¿Qué tengo agendado el 2028-02-29?"],
      [
        "Consulta mis citas con prioridad alta",
        "Consulta mis citas del 2028-02-29 con prioridad alta",
      ],
      [
        "Busca mis citas tituladas «Archivo»",
        "Busca mis citas tituladas «Archivo» el 2028-02-29",
      ],
      [
        "¿Tengo citas con el título «Visita»?",
        "¿Tengo citas el 2028-02-29 con el título «Visita»?",
      ],
      ["¿Cuáles son mis citas?", "¿Cuáles son mis citas del 2028-02-29?"],
    ]) {
      await command.fill(source);
      await prepare.click();
      await page.getByLabel("Fecha de consulta").fill("2028-02-29");
      await apply.click();
      assert.equal(await command.inputValue(), completed);
    }
    await command.fill("Consulta mis citas");
    await prepare.click();
    await page.getByLabel("Fecha de consulta").fill("2028-02-29");
    await apply.click();
    assert.equal(
      await command.inputValue(),
      "Consulta mis citas del 2028-02-29",
    );
    await command.fill("Cancela la cita");
    await prepare.click();
    const title = page.getByLabel("Título exacto");
    await title.fill("No válida; cancela otra");
    assert.equal(await apply.isDisabled(), true);
    await title.fill("Consulta ficticia");
    await apply.click();
    assert.equal(
      await command.inputValue(),
      "Cancela la cita «Consulta ficticia»",
    );
    assert.equal(
      await page.evaluate(
        () => window.calls.filter((c) => c[0] === "click").length,
      ),
      0,
    );
    for (const instruction of [
      "Marca como realizada la cita",
      "Completa la cita",
    ]) {
      await command.fill(instruction);
      await prepare.click();
      await page.getByLabel("Título exacto").fill("Visita de prueba");
      await apply.click();
      assert.equal(
        await command.inputValue(),
        instruction + " «Visita de prueba»",
      );
    }
    await page.evaluate(() => {
      window.forceClarification = true;
    });
    for (const [base, answer] of [
      [
        "Agenda visita mañana a las 14:30 en oficina modalidad virtual",
        "El motivo es revisar las cuentas.",
      ],
      [
        "Agenda visita mañana a las 14:30 durante una hora y media en oficina modalidad virtual",
        "El motivo es revisar las cuentas.",
      ],
      [
        "Agenda visita mañana a las 14:30 en oficina modalidad virtual",
        "El motivo que faltaba es revisar las cuentas.",
      ],
      [
        "Agenda visita mañana a las 14:30 para revisar las cuentas modalidad presencial",
        "El lugar es la oficina, dirección calle de los Pinos 44.",
      ],
      [
        "Agenda visita mañana a las 14:30 para revisar las cuentas modalidad virtual",
        "El lugar que faltaba es la oficina.",
      ],
    ]) {
      await command.fill(base);
      assert.equal(await page.getByLabel("Respuesta de aclaración").count(), 0);
      await prepare.click();
      const response = page.getByLabel("Respuesta de aclaración");
      await response.waitFor();
      assert.equal(await apply.isDisabled(), true);
      for (const invalid of [
        "El motivo es revisar cuentas. El lugar es oficina.",
        "El lugar es oficina, dirección calle pino. El motivo es revisar cuentas.",
      ]) {
        await response.fill(invalid);
        assert.equal(await apply.isDisabled(), true);
      }
      if (base.includes("modalidad presencial")) {
        await response.fill("El lugar es la oficina.");
        assert.equal(await apply.isDisabled(), true);
      }
      await response.fill(answer);
      const expected = base + ". " + answer;
      await page.getByText(expected, { exact: true }).waitFor();
      const before = await page.evaluate(
        () => window.calls.filter((c) => c[0] === "prepare").length,
      );
      await apply.click();
      assert.equal(await command.inputValue(), expected);
      assert.equal(
        await page.evaluate(
          () => window.calls.filter((c) => c[0] === "prepare").length,
        ),
        before,
      );
    }
    await command.fill(
      "Agenda visita mañana a las 14:30 para revisar las cuentas en oficina modalidad virtual",
    );
    await prepare.click();
    await page.getByText("Faltan datos.").waitFor();
    assert.equal(await page.getByLabel("Respuesta de aclaración").count(), 0);
    const generic =
      "Agenda una cita mañana a las 14:30 para revisar las cuentas en oficina modalidad virtual";
    await command.fill(generic);
    assert.equal(await page.getByLabel("Título", { exact: true }).count(), 0);
    await prepare.click();
    const missingTitle = page.getByLabel("Título", { exact: true });
    await missingTitle.waitFor();
    assert.equal(await apply.isDisabled(), true);
    for (const unsafe of [
      "una cita",
      "visita con alguien",
      "revisión mañana",
      "revisión; cancela otra",
    ]) {
      await missingTitle.fill(unsafe);
      assert.equal(await apply.isDisabled(), true, unsafe);
    }
    await missingTitle.fill("revisión contable");
    const filled =
      "Agenda revisión contable mañana a las 14:30 para revisar las cuentas en oficina modalidad virtual";
    await page.getByText(filled, { exact: true }).waitFor();
    const beforeTitle = await page.evaluate(
      () => window.calls.filter((c) => c[0] === "prepare").length,
    );
    await apply.click();
    assert.equal(await command.inputValue(), filled);
    assert.equal(
      await page.evaluate(
        () => window.calls.filter((c) => c[0] === "prepare").length,
      ),
      beforeTitle,
    );
    await command.fill(
      "Agenda una cita titulada una cita mañana a las 14:30 para revisar las cuentas en oficina modalidad virtual",
    );
    await prepare.click();
    await missingTitle.fill("revisión contable");
    const filledTitled =
      "Agenda una cita titulada revisión contable mañana a las 14:30 para revisar las cuentas en oficina modalidad virtual";
    await page.getByText(filledTitled, { exact: true }).waitFor();
    const beforeTitled = await page.evaluate(
      () => window.calls.filter((c) => c[0] === "prepare").length,
    );
    await apply.click();
    assert.equal(await command.inputValue(), filledTitled);
    assert.equal(
      await page.evaluate(
        () => window.calls.filter((c) => c[0] === "prepare").length,
      ),
      beforeTitled,
    );
    await command.fill(
      "Agenda visita con Ana mañana a las 14:30 para revisar las cuentas en oficina modalidad virtual",
    );
    await prepare.click();
    await page.getByText("Faltan datos.").waitFor();
    assert.equal(await page.getByLabel("Título", { exact: true }).count(), 0);
    assert.equal(await apply.count(), 0);
    const placeFirst =
      "Agenda visita mañana a las tres de la tarde en oficina para revisar las cuentas";
    await command.fill(placeFirst);
    await prepare.click();
    await page.getByText("Faltan datos.").waitFor();
    assert.equal(await draftReason.count(), 0);
    assert.equal(await draftPlace.count(), 0);
    await modality.selectOption("virtual");
    const reconstructed = placeFirst + " modalidad virtual";
    await page.getByText(reconstructed, { exact: true }).waitFor();
    const beforePlaceFirst = await page.evaluate(
      () => window.calls.filter((c) => c[0] === "prepare").length,
    );
    await apply.click();
    assert.equal(await command.inputValue(), reconstructed);
    assert.equal(
      await page.evaluate(
        () => window.calls.filter((c) => c[0] === "prepare").length,
      ),
      beforePlaceFirst,
    );
    for (const [instruction, reason, place] of [
      [
        "Agenda reunión de ventas mañana a las tres de la tarde para revisar gastos en oficina",
        false,
        false,
      ],
      [
        "Agenda revisión dentro de una semana a las nueve de la mañana en oficina para revisar gastos",
        false,
        false,
      ],
      ["Programa revisión en dos días a las 14:15", true, true],
      [
        "Por favor, programa control mensual para el 20 de mayo de 2028 a las 14:30 para revisar facturas en oficina",
        false,
        false,
      ],
      ["Agéndame una cita de seguimiento para mañana a las 10:00", true, true],
      ["Crea una cita titulada revisión el 2028-05-20 a las 10:00", true, true],
    ]) {
      await command.fill(instruction);
      assert.equal(await modality.count(), 0);
      await prepare.click();
      assert.equal(await page.getByLabel("Título", { exact: true }).count(), 0);
      assert.equal(await page.getByLabel("Fecha (AAAA-MM-DD)").count(), 0);
      assert.equal(await page.getByLabel("Hora", { exact: true }).count(), 0);
      if (reason) await draftReason.fill("revisar gastos");
      else assert.equal(await draftReason.count(), 0);
      if (place) await draftPlace.fill("oficina");
      else assert.equal(await draftPlace.count(), 0);
      await modality.selectOption("virtual");
      const expected =
        instruction +
        (reason ? " para revisar gastos" : "") +
        (place ? " en oficina" : "") +
        " modalidad virtual";
      await page.getByText(expected, { exact: true }).waitFor();
      const before = await page.evaluate(
        () => window.calls.filter((c) => c[0] === "prepare").length,
      );
      await apply.click();
      assert.equal(await command.inputValue(), expected);
      assert.equal(
        await page.evaluate(
          () => window.calls.filter((c) => c[0] === "prepare").length,
        ),
        before,
      );
    }
    for (const instruction of [
      "Agenda una cita mañana a las 10:00",
      "Agenda una reunión mañana a las 10:00",
      "Agenda visita con un contacto mañana a las 10:00",
      "Agenda cita cada semana mañana a las 10:00",
      "Agenda visita privada mañana a las 10:00",
      "Agenda visita lunes mañana a las 10:00",
      "Agenda visita mañana a las 10:00 y cancela otra",
      "Agenda visita quizás mañana a las 10:00",
      "Agenda visita el 31 de febrero de 2028 a las 10:00",
      "Agenda visita el 2028-02-30 a las 10:00",
      "Agenda un turno mañana a las 10:00 en oficina para revisar las cuentas",
      "Agenda visita mañana a las 10:00 en oficina para revisar las cuentas y cancela otra",
    ]) {
      await command.fill(instruction);
      await prepare.click();
      await page.getByText("Faltan datos.").waitFor();
      assert.equal(await apply.count(), 0, instruction);
    }
    const full =
      "Reserva revisión interna mañana a las 10:00 para revisar facturas en oficina modalidad presencial dirección calle pino";
    await command.fill(full);
    await prepare.click();
    await page.getByText("Faltan datos.").waitFor();
    assert.equal(await modality.count(), 0);
    assert.equal(await draftAddress.count(), 0);
    assert.equal(await apply.isDisabled(), false);
    await apply.click();
    assert.equal(await command.inputValue(), full);
    for (const instruction of [
      "Por favor, da por realizada mi reunión",
      "Marca como completada mi cita",
      "Por favor cancela mi reunión",
      "Cancelar la cita",
    ]) {
      await command.fill(instruction);
      assert.equal(await page.getByLabel("Título exacto").count(), 0);
      await prepare.click();
      await page.getByLabel("Título exacto").fill("Visita ficticia");
      const before = await page.evaluate(
        () => window.calls.filter((c) => c[0] === "prepare").length,
      );
      await page
        .getByText(instruction + " «Visita ficticia»", { exact: true })
        .waitFor();
      await apply.click();
      assert.equal(
        await command.inputValue(),
        instruction + " «Visita ficticia»",
      );
      assert.equal(
        await page.evaluate(
          () => window.calls.filter((c) => c[0] === "prepare").length,
        ),
        before,
      );
    }
    for (const instruction of [
      "Por favor, da por realizada mi reunión",
      "Marca como completada mi cita",
      "Por favor cancela mi reunión",
      "Cancelar la cita",
    ]) {
      await command.fill(instruction + " titulada Revisión anual");
      assert.equal(await page.getByLabel("Título exacto").count(), 0);
      await prepare.click();
      const field = page.getByLabel("Título exacto");
      assert.equal(await field.inputValue(), "Revisión anual");
      await field.fill("Revisión corregida");
      const before = await page.evaluate(
        () => window.calls.filter((c) => c[0] === "prepare").length,
      );
      await page
        .getByText(instruction + " «Revisión corregida»", { exact: true })
        .waitFor();
      await apply.click();
      assert.equal(
        await command.inputValue(),
        instruction + " «Revisión corregida»",
      );
      assert.equal(
        await page.evaluate(
          () => window.calls.filter((c) => c[0] === "prepare").length,
        ),
        before,
      );
    }
    for (const suffix of [
      "Revisión y cancela la cita",
      "No revisión",
      "«Revisión»",
      "Revisión, oficina",
      "Revisión para oficina",
      "Revisión mañana",
      "Revisión lunes",
      "Revisión a las tres",
      "Revisión 2028-02-29",
      "Revisión; completa la cita",
      "Revisión / otra",
    ]) {
      await command.fill("Cancelar la cita titulada " + suffix);
      await prepare.click();
      await page.getByText("Faltan datos.").waitFor();
      assert.equal(await page.getByLabel("Título exacto").count(), 0, suffix);
    }
    await command.fill("cancela" + " ".repeat(480) + "la cita");
    await prepare.click();
    await page.getByLabel("Título exacto").fill("Título suficientemente largo");
    assert.equal(await apply.isDisabled(), true);
    await page.evaluate(() => {
      window.forceClarification = false;
    });
    for (const bad of [
      "Completa la cita delegada",
      "Completa la cita desconocida",
    ]) {
      await command.fill(bad);
      await prepare.click();
      await page
        .getByText("No se pudo completar la solicitud. Inténtalo de nuevo.")
        .waitFor();
      assert.equal(
        await page
          .getByRole("button", { name: "Confirmar esta propuesta" })
          .count(),
        0,
      );
      assert.equal(
        await page.evaluate(
          () => window.calls.filter((c) => c[0] === "click").length,
        ),
        0,
      );
    }
    for (const replaying of [false, true]) {
      await page.evaluate((value) => {
        window.completing = true;
        window.replaying = value;
      }, replaying);
      await command.fill("Completa la cita «Visita de prueba»");
      await prepare.click();
      await page
        .getByRole("heading", {
          name: "Marcar cita como realizada: Visita de prueba",
        })
        .waitFor();
      await page
        .getByText("2028-05-20T14:30:00-06:00 America/Guatemala")
        .waitFor();
      assert.equal(
        await page.evaluate(
          () => window.calls.filter((c) => c[0] === "click").length,
        ),
        replaying ? 1 : 0,
      );
      await page
        .getByRole("button", { name: "Confirmar esta propuesta" })
        .click();
      await page.getByText("Operación aplicada.").waitFor();
    }
    await page.evaluate(() => {
      window.completing = false;
      window.calls = [];
    });
    await command.fill(
      "Consulta mis citas de hoy tituladas «Archivo» con prioridad alta",
    );
    await prepare.click();
    await page.getByText("Título exacto · Archivo", { exact: true }).waitFor();
    await page.getByText("Prioridad · alta", { exact: true }).waitFor();
    await page.getByText("La consulta no devolvió citas.").waitFor();
    assert.equal(
      await page
        .getByRole("button", { name: "Confirmar esta propuesta" })
        .count(),
      0,
    );
    await command.fill("Consulta mi rango");
    await prepare.click();
    const rangeArticle = page.locator("article");
    await page.getByText("Visita de rango", { exact: true }).waitFor();
    const expectedRange = await page.evaluate(() => {
      const f = new Intl.DateTimeFormat("es-MX", {
        dateStyle: "full",
        timeZone: "UTC",
      });
      return ["2028-05-20", "2028-05-22"].map((d) =>
        f.format(new Date(d + "T12:00:00Z")),
      );
    });
    assert.ok(
      (await rangeArticle.locator("h3").innerText()).includes(
        expectedRange.join(" – "),
      ),
    );
    const expectedInstant = await page.evaluate(() =>
      new Intl.DateTimeFormat("es-MX", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: "America/Guatemala",
      }).format(new Date("2028-05-21T02:30:00Z")),
    );
    assert.ok((await rangeArticle.innerText()).includes(expectedInstant));
    assert.match(await rangeArticle.innerText(), /Sin hora.*exclusivo/s);
    assert.match(await rangeArticle.innerText(), /Todo el día.*exclusivo/s);
    const expectedBounds = await page.evaluate(() => {
      const f = new Intl.DateTimeFormat("es-MX", {
        dateStyle: "full",
        timeZone: "UTC",
      });
      return ["2028-05-20", "2028-05-21", "2028-05-22", "2028-05-23"].map((d) =>
        f.format(new Date(d + "T12:00:00Z")),
      );
    });
    const dateOnly = await rangeArticle
      .getByText("Fecha de rango", { exact: true })
      .locator("..")
      .innerText();
    const allDay = await rangeArticle
      .getByText("Todo el rango", { exact: true })
      .locator("..")
      .innerText();
    assert.ok(
      dateOnly.includes(expectedBounds[1]) &&
        dateOnly.includes(expectedBounds[2]),
    );
    assert.ok(
      allDay.includes(expectedBounds[0]) && allDay.includes(expectedBounds[3]),
    );
    await page.getByText(/Vista parcial/).waitFor();
    await page.evaluate(() => window.mount("session-a", "en-US"));
    await page.getByRole("heading", { name: /My calendar/ }).waitFor();
    assert.match(
      await page.locator("article").innerText(),
      /No time set.*exclusive/s,
    );
    assert.match(
      await page.locator("article").innerText(),
      /All day.*exclusive/s,
    );
    await page.getByText(/Partial results/).waitFor();
    await page.evaluate(() => window.mount("session-a"));
    await page.getByRole("heading", { name: /Mi agenda/ }).waitFor();
    await command.fill("Consulta disponibilidad mañana");
    await prepare.click();
    await page.getByText(/Ocupación de agenda delegada/).waitFor();
    await page.getByText(/Información parcial/).waitFor();
    assert.equal(await page.locator("article li").count(), 1);
    assert.equal(
      await page
        .getByRole("button", { name: "Confirmar esta propuesta" })
        .count(),
      0,
    );
    await command.fill("Cambio de contexto");
    assert.equal(await page.locator("article").count(), 0);
    await page.evaluate(() => {
      window.calls = [];
    });
    await page
      .getByLabel("Instrucción en español")
      .fill("Consulta mis citas de hoy");
    await page.getByLabel("Zona horaria IANA").fill("America/Guatemala");
    await page.getByRole("button", { name: "Revisar instrucción" }).click();
    await page.getByText("Consulta ficticia", { exact: true }).waitFor();
    await page.getByText(/Vista parcial/).waitFor();
    assert.equal(
      await page
        .getByRole("button", { name: "Confirmar esta propuesta" })
        .count(),
      0,
    );
    assert.deepEqual(
      await page.evaluate(
        () => window.calls.find((c) => c[0] === "prepare")[1].controls[0],
      ),
      { timeZone: "America/Guatemala" },
    );
    await page.getByLabel("Instrucción en español").fill("Nueva instrucción");
    assert.equal(
      await page.getByText("Consulta ficticia", { exact: true }).count(),
      0,
    );
    await page
      .getByLabel("Instrucción en español")
      .fill("Crea una cita ficticia");
    await page.getByLabel("Zona horaria IANA").fill("America/Guatemala");
    await page
      .getByLabel("Visibilidad de citas nuevas")
      .selectOption("PRIVATE");
    await page.getByRole("button", { name: "Revisar instrucción" }).click();
    await page
      .getByRole("heading", { name: "Crear cita: Cita ficticia" })
      .waitFor();
    await page.getByText("Mi agenda", { exact: true }).waitFor();
    assert.doesNotMatch(
      await page.locator("article").innerText(),
      /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/i,
    );
    assert.equal(
      await page.evaluate(
        () => window.calls.filter((c) => c[0] === "click").length,
      ),
      0,
    );
    await page
      .getByRole("button", { name: "Confirmar esta propuesta" })
      .click();
    await page.getByRole("button", { name: "Confirmar este cruce" }).waitFor();
    assert.equal(
      await page.evaluate(
        () => window.calls.filter((c) => c[0] === "click").length,
      ),
      1,
    );
    await page.getByRole("button", { name: "Confirmar este cruce" }).click();
    await page.getByText("Operación aplicada.").waitFor();
    assert.deepEqual(
      await page.evaluate(() =>
        window.calls.filter((c) => c[0] === "click").map((c) => c[1].action),
      ),
      ["confirm", "confirm-overlap"],
    );
    await page.getByLabel("Instrucción en español").fill("Cancela mi cita");
    await page.getByLabel("Zona horaria IANA").fill("");
    await page.getByLabel("Visibilidad de citas nuevas").selectOption("");
    await page.getByRole("button", { name: "Revisar instrucción" }).click();
    await page
      .getByRole("heading", { name: "Cancelar cita: Visita ficticia" })
      .waitFor();
    await page.getByText("Mi agenda", { exact: true }).waitFor();
    assert.deepEqual(
      await page.evaluate(
        () => window.calls.filter((c) => c[0] === "prepare").at(-1)[1].controls,
      ),
      [],
    );
    await page.evaluate(() => window.mount("session-b"));
    await page.waitForFunction(
      () => !document.body.textContent.includes("Visita ficticia"),
    );
    assert.equal(
      await page.getByLabel("Instrucción en español").inputValue(),
      "",
    );
    await page
      .getByLabel("Instrucción en español")
      .fill("Crea una cita delegada");
    await page.getByRole("button", { name: "Revisar instrucción" }).click();
    await page
      .getByRole("heading", { name: "Crear cita: Cita ficticia" })
      .waitFor();
    await page
      .getByText("Agenda delegada seleccionada", { exact: true })
      .waitFor();
    assert.doesNotMatch(
      await page.locator("article").innerText(),
      /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/i,
    );
    await page.evaluate(() => window.mount("session-b", "en-US"));
    await page
      .getByRole("heading", { name: "Create appointment: Cita ficticia" })
      .waitFor();
    await page
      .getByText("Selected delegated calendar", { exact: true })
      .waitFor();
    await page
      .getByLabel("Instruction in Spanish")
      .fill("Crea una cita ficticia");
    await page.getByRole("button", { name: "Review instruction" }).click();
    await page.getByText("My calendar", { exact: true }).waitFor();
    await page.evaluate(() => window.mount("session-b"));
    await page.evaluate(() => {
      window.denyVoice = true;
      window.spoken = [];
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
          speak: (u) => {
            if (window.failSynthesis)
              throw Error("Synthetic synthesis failure");
            window.spoken.push([u.text, u.rate]);
            u.onstart();
          },
          cancel: () => window.spoken.push(["stop"]),
          pause: () => window.spoken.push(["pause"]),
          resume: () => window.spoken.push(["resume"]),
        },
      });
      const tracks = (window.testAudioTracks = []);
      const createProcessor = AudioContext.prototype.createScriptProcessor;
      AudioContext.prototype.createScriptProcessor = function (...args) {
        const processor = createProcessor.apply(this, args);
        processor.addEventListener("audioprocess", (event) => {
          if (
            event.inputBuffer.getChannelData(0).some((sample) => sample !== 0)
          )
            window.testAudioReceivedSamples = true;
        });
        return processor;
      };
      Object.defineProperty(navigator, "mediaDevices", {
        value: {
          getUserMedia: async () => {
            if (window.holdMicPermission) {
              const permission = Promise.withResolvers();
              window.releaseMicPermission = permission.resolve;
              await permission.promise;
            }
            const audio = new AudioContext({ sampleRate: 16000 });
            const output = audio.createMediaStreamDestination();
            const oscillator = audio.createOscillator();
            oscillator.connect(output);
            oscillator.start();
            const track = output.stream.getAudioTracks()[0];
            const stop = track.stop.bind(track);
            track.stop = () => {
              stop();
              void audio.close();
            };
            tracks.push(track);
            await audio.resume();
            return output.stream;
          },
        },
        configurable: true,
      });
    });
    const enable = page.getByRole("button", {
      name: "Habilitar micrófono para esta sesión",
    });
    const record = page.getByRole("button", { name: "Grabar instrucción" });
    await enable.waitFor();
    assert.equal(await record.count(), 0);
    const notices = page.getByLabel(
      "Escuchar avisos generales en este dispositivo",
    );
    assert.equal(await notices.isChecked(), false);
    await enable.click();
    await record.click();
    await page
      .getByText(
        "No se pudo grabar o transcribir. Puedes escribir la instrucción.",
      )
      .waitFor();
    assert.equal(await page.evaluate(() => window.testAudioTracks.length), 0);
    assert.deepEqual(
      await page.evaluate(
        () => window.calls.find((c) => c[0] === "privacy")[1],
      ),
      {
        microphone: true,
        notices: false,
        name: false,
        case: false,
        address: false,
        time: false,
        reason: false,
        rate: 1,
      },
    );
    assert.equal(await page.evaluate(() => window.spoken.length), 0);
    await page
      .getByRole("button", { name: "Desactivar voz y revisar privacidad" })
      .click();
    await notices.check();
    await page
      .getByRole("combobox", { name: "Velocidad de lectura" })
      .selectOption("1.25");
    await enable.click();
    await page.evaluate(() => {
      window.denyVoice = false;
    });
    await record.click();
    await page.getByText("Micrófono activo").waitFor();
    await page.waitForFunction(
      () => window.testAudioReceivedSamples === true,
      undefined,
      { timeout: 5000 },
    );
    await page.getByRole("button", { name: "Terminar grabación" }).click();
    const transcript = page.getByRole("textbox", {
      name: "Transcripción",
      exact: true,
    });
    await transcript.waitFor();
    assert.equal(await transcript.inputValue(), "Cancela la cita equivocada");
    assert.deepEqual(await page.evaluate(() => window.spoken[0]), [
      "Revisa la transcripción antes de continuar.",
      1.25,
    ]);
    await page.getByRole("button", { name: "Pausar aviso" }).click();
    await page.getByRole("button", { name: "Reanudar aviso" }).click();
    await page.getByRole("button", { name: "Detener aviso" }).click();
    assert.deepEqual(await page.evaluate(() => window.spoken.slice(1)), [
      ["pause"],
      ["resume"],
      ["stop"],
    ]);
    const wav = await page.evaluate(() =>
      window.calls.find((c) => c[0] === "wav"),
    );
    assert.equal(wav[1], "audio/wav");
    assert.equal(wav[2], 44 + wav[5]);
    assert.ok(wav[5] > 0);
    assert.deepEqual(wav.slice(3, 5), [16000, 1]);
    assert.equal(wav[6], false);
    assert.deepEqual(wav.slice(7), [["RIFF", "WAVE", "fmt ", "data"], 1, 16]);
    await page
      .getByRole("button", { name: "Interpretar transcripción" })
      .click();
    await page.getByText("¿Cuál cita?").waitFor();
    assert.equal(await transcript.inputValue(), "Cancela la cita equivocada");
    await transcript.fill("Cancela la cita correcta");
    await page
      .getByRole("button", { name: "Interpretar transcripción" })
      .click();
    await page
      .getByRole("heading", { name: "Cancelar cita: Visita por voz" })
      .waitFor();
    assert.deepEqual(
      await page.evaluate(
        () => window.calls.filter((c) => c[0] === "voice.prepare").at(-1)[1],
      ),
      { revision: 8, text: "Cancela la cita correcta", controls: [] },
    );
    assert.equal(
      await page.evaluate(
        () => window.calls.filter((c) => c[0] === "voice.click").length,
      ),
      0,
    );
    await page
      .getByRole("button", { name: "Confirmar esta propuesta" })
      .click();
    await page.getByText("Operación aplicada.").waitFor();
    assert.deepEqual(
      await page.evaluate(() =>
        window.calls
          .filter((c) => c[0] === "voice.click")
          .map((c) => c[1].action),
      ),
      ["confirm"],
    );
    assert.deepEqual(
      await page.evaluate(() =>
        window.spoken
          .filter((part) => part.length === 2)
          .map((part) => part[0]),
      ),
      [
        "Revisa la transcripción antes de continuar.",
        "Se necesita una aclaración.",
        "Hay una propuesta para revisar.",
        "La operación se aplicó.",
      ],
    );

    await page.evaluate(() => {
      window.multiVoice = true;
      window.testAudioReceivedSamples = false;
    });
    await record.click();
    await page.getByText("Micrófono activo").waitFor();
    await page.waitForFunction(
      () => window.testAudioReceivedSamples === true,
      undefined,
      { timeout: 5000 },
    );
    await page.getByRole("button", { name: "Terminar grabación" }).click();
    await transcript.waitFor();
    await page
      .getByRole("button", { name: "Interpretar transcripción" })
      .click();
    await page
      .getByRole("heading", { name: "Instrucción 2", exact: true })
      .waitFor();
    assert.equal(await transcript.inputValue(), multiple);
    await page
      .getByLabel("Editar instrucción 2")
      .fill("Cancela la cita «Faro»");
    const beforeVoiceSteps = await page.evaluate(
      () => window.calls.filter((c) => c[0] === "voice.prepare").length,
    );
    await page
      .getByRole("button", { name: "Aplicar cambios al mensaje" })
      .click();
    assert.equal(
      await transcript.inputValue(),
      "📅 Consulta mis citas; Cancela la cita «Faro»; Completa la cita",
    );
    assert.equal(
      await page.evaluate(
        () => window.calls.filter((c) => c[0] === "voice.prepare").length,
      ),
      beforeVoiceSteps,
    );
    await page
      .getByText("Revisa y corrige la transcripción antes de enviarla.")
      .waitFor();
    await page.getByRole("button", { name: "Cancelar audio" }).click();
    await page.evaluate(() => {
      window.multiVoice = false;
    });
    await page.evaluate(() => {
      window.civilTitleVoice = true;
      window.testAudioReceivedSamples = false;
    });
    await record.click();
    await page.getByText("Micrófono activo").waitFor();
    await page.waitForFunction(
      () => window.testAudioReceivedSamples === true,
      undefined,
      { timeout: 5000 },
    );
    await page.getByRole("button", { name: "Terminar grabación" }).click();
    await transcript.waitFor();
    await page
      .getByRole("button", { name: "Interpretar transcripción" })
      .click();
    const voiceTitle = page.getByRole("group", {
      name: "Revisa el título exacto",
    });
    await voiceTitle.waitFor();
    const voiceRequests = await page.evaluate(
      () => window.calls.filter((c) => c[0] === "voice.prepare").length,
    );
    await voiceTitle
      .getByRole("button", { name: "Usar instrucción completa" })
      .click();
    assert.equal(
      await transcript.inputValue(),
      "Agenda «Taller» mañana sin hora para revisar cuentas en oficina modalidad virtual",
    );
    assert.equal(
      await page.evaluate(
        () => window.calls.filter((c) => c[0] === "voice.prepare").length,
      ),
      voiceRequests,
    );
    await page
      .getByText("Revisa y corrige la transcripción antes de enviarla.")
      .waitFor();
    await page.getByRole("button", { name: "Cancelar audio" }).click();
    await page.evaluate(() => {
      window.civilTitleVoice = false;
    });

    await page.getByRole("button", { name: "Grabar instrucción" }).click();
    await page.getByText("Micrófono activo").waitFor();
    await page.getByRole("button", { name: "Cancelar audio" }).click();
    await page.waitForFunction(() =>
      window.testAudioTracks.every((t) => t.readyState === "ended"),
    );
    assert.equal(
      await page.evaluate(
        () => window.calls.filter((c) => c[0] === "wav").length,
      ),
      3,
    );
    // Synthetic transport and oscillator exercise browser fallback, not real STT/TTS.
    await page.evaluate(() => {
      window.failTranscription = true;
      window.testAudioReceivedSamples = false;
    });
    await record.click();
    await page.getByText("Micrófono activo").waitFor();
    await page.waitForFunction(() => window.testAudioReceivedSamples === true);
    await page.getByRole("button", { name: "Terminar grabación" }).click();
    await page
      .getByText(
        "No se pudo grabar o transcribir. Puedes escribir la instrucción.",
      )
      .waitFor();
    await page.waitForFunction(() =>
      window.testAudioTracks.every((t) => t.readyState === "ended"),
    );
    const spokenBeforeText = await page.evaluate(() => window.spoken.length);
    await page.getByLabel("Instrucción en español").fill("Consulta mis citas");
    await page.getByRole("button", { name: "Revisar instrucción" }).click();
    await page.getByText("Faltan datos.").waitFor();
    assert.equal(
      await page.evaluate(() => window.spoken.length),
      spokenBeforeText,
    );

    await page.evaluate(() => {
      window.failTranscription = false;
      window.failSynthesis = true;
      window.testAudioReceivedSamples = false;
    });
    await record.click();
    await page.getByText("Micrófono activo").waitFor();
    await page.waitForFunction(() => window.testAudioReceivedSamples === true);
    await page.getByRole("button", { name: "Terminar grabación" }).click();
    await transcript.waitFor();
    assert.equal(await transcript.inputValue(), "Cancela la cita equivocada");
    await page
      .getByRole("button", { name: "Interpretar transcripción" })
      .click();
    await page.getByText("¿Cuál cita?").waitFor();
    assert.equal(
      await page.evaluate(() => window.spoken.length),
      spokenBeforeText,
    );
    await page.getByRole("button", { name: "Cancelar audio" }).click();
    await page.waitForFunction(() =>
      window.testAudioTracks.every((t) => t.readyState === "ended"),
    );
    await page.evaluate(() => {
      window.failSynthesis = false;
    });

    const spokenBeforeRevocation = await page.evaluate(
      () => window.spoken.length,
    );
    await page.evaluate(() => {
      window.holdVoiceReply = true;
      window.testAudioReceivedSamples = false;
    });
    await record.click();
    await page.getByText("Micrófono activo").waitFor();
    await page.waitForFunction(() => window.testAudioReceivedSamples === true);
    await page.getByRole("button", { name: "Terminar grabación" }).click();
    await page.waitForFunction(() => Boolean(window.pendingVoiceReply));
    await page
      .getByRole("button", { name: "Desactivar voz y revisar privacidad" })
      .click();
    await enable.waitFor();
    assert.equal(await notices.isChecked(), false);
    assert.equal(await record.count(), 0);
    assert.equal(
      await page.evaluate(() => window.pendingVoiceReply.signal.aborted),
      true,
    );
    await page.evaluate(async () => {
      window.pendingVoiceReply.release();
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
    });
    assert.equal(await page.evaluate(() => window.lateVoiceDelivered), true);
    assert.equal(await transcript.count(), 0);
    assert.equal(
      await page.getByLabel("Instrucción en español").inputValue(),
      "",
    );
    assert.equal(
      await page.evaluate(() => window.spoken.length),
      spokenBeforeRevocation,
    );
    await page.waitForFunction(() =>
      window.testAudioTracks.every((track) => track.readyState === "ended"),
    );
    const beforePermission = await page.evaluate(() => {
      window.holdMicPermission = true;
      return {
        tracks: window.testAudioTracks.length,
        transfers: window.calls.filter(([kind]) => kind === "wav").length,
      };
    });
    await notices.check();
    await enable.click();
    await record.click();
    await page.waitForFunction(() => Boolean(window.releaseMicPermission));
    await page
      .getByRole("button", { name: "Desactivar voz y revisar privacidad" })
      .click();
    await enable.waitFor();
    await page.evaluate(() => window.releaseMicPermission());
    await page.waitForFunction(
      (count) =>
        window.testAudioTracks.length === count + 1 &&
        window.testAudioTracks.at(-1).readyState === "ended",
      beforePermission.tracks,
    );
    assert.equal(await record.count(), 0);
    assert.equal(await notices.isChecked(), false);
    assert.equal(
      await page.evaluate(
        () => window.calls.filter(([kind]) => kind === "wav").length,
      ),
      beforePermission.transfers,
    );
    await notices.check();
    await enable.click();

    await page
      .getByLabel("Instrucción en español")
      .fill("Texto privado ficticio");
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        value: "hidden",
        configurable: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForFunction(
      () => document.querySelector("textarea").value === "",
    );
    await enable.waitFor();
    assert.equal(await notices.isChecked(), false);
    assert.equal(await record.count(), 0);
  } finally {
    await browser.close();
  }
});

test("local ambiguous clock clarification preserves the entire instruction", async () => {
  const root = path.resolve(__dirname, "..");
  const source = `import React from 'react'; import {createRoot} from 'react-dom/client';
    import {NluClockClarification,ambiguousClock} from './src/NluClockClarification';
    const root=createRoot(document.getElementById('root')); window.applied=[];
    window.canClarify=ambiguousClock;
    window.mountClock=(text,locale='es-MX')=>root.render(<NluClockClarification key={text} text={text} locale={locale} onApply={value=>window.applied.push(value)}/>);`;
  const bundle = await esbuild.build({
    stdin: {
      contents: source,
      resolveDir: root,
      sourcefile: "clock-fixture.tsx",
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
    const page = await browser.newPage();
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const input =
      "Agenda visita mañana a las tres y media para revisar las cuentas en oficina modalidad virtual";
    assert.equal(
      await page.evaluate((value) => window.canClarify(value), input),
      true,
    );
    await page.evaluate((value) => window.mountClock(value), input);
    const apply = page.getByRole("button", {
      name: "Usar instrucción completa",
    });
    await apply.waitFor();
    assert.equal(await apply.isDisabled(), true);
    assert.equal(
      await page.getByRole("radio", { name: "03:30" }).isChecked(),
      false,
    );
    assert.equal(
      await page.getByRole("radio", { name: "15:30" }).isChecked(),
      false,
    );
    await page.getByRole("radio", { name: "15:30" }).check();
    const preview = input.replace("tres y media", "15:30");
    await page.getByText(preview, { exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.applied), []);
    await apply.click();
    assert.deepEqual(await page.evaluate(() => window.applied), [preview]);
    const quoted =
      "Agenda «📅 Visita» mañana a las 3 durante 45 minutos, motivo: informe, lugar: oficina, modalidad: virtual con prioridad ALTA.";
    await page.evaluate((value) => window.mountClock(value), quoted);
    await page.getByRole("radio", { name: "03:00" }).check();
    const expected = quoted.replace("a las 3", "a las 03:00");
    await page.getByText(expected, { exact: true }).waitFor();
    await apply.click();
    assert.equal(await page.evaluate(() => window.applied.at(-1)), expected);
    const midnight =
      "Agenda visita el 2028-05-20 a las doce para revisar cuentas en oficina modalidad virtual";
    await page.evaluate((value) => window.mountClock(value), midnight);
    await page.getByRole("radio", { name: "00:00" }).waitFor();
    assert.equal(await page.getByRole("radio", { name: "00:00" }).count(), 1);
    assert.equal(await page.getByRole("radio", { name: "12:00" }).count(), 1);
    for (const invalid of [
      "Agenda visita mañana a las tres de la tarde para revisar cuentas en oficina modalidad virtual",
      "Agenda visita mañana a las uno para revisar cuentas en oficina modalidad virtual",
      "Agenda visita mañana de tres a cuatro para revisar cuentas en oficina modalidad virtual",
      "No agenda visita mañana a las tres para revisar cuentas en oficina modalidad virtual",
      "Agenda «Visita a las tres» mañana a las tres para revisar cuentas en oficina modalidad virtual",
      "Agenda visita mañana pasado mañana a las tres para revisar cuentas en oficina modalidad virtual",
      "Agenda visita el 2028-02-30 a las tres para revisar cuentas en oficina modalidad virtual",
      "Agenda visita mañana a las tres para revisar cuentas en oficina modalidad virtual y cancela la cita",
      "Completa la cita mañana a las tres para revisar cuentas en oficina modalidad virtual",
      "Agenda visita mañana a las tres para revisar cuentas en oficina modalidad presencial",
    ]) {
      assert.equal(
        await page.evaluate((value) => window.canClarify(value), invalid),
        false,
        invalid,
      );
    }
  } finally {
    await browser.close();
  }
});

test("weekday clarification asks for a matching date and preserves the instruction", async () => {
  const root = path.resolve(__dirname, "..");
  const source = `import React from 'react'; import {createRoot} from 'react-dom/client'; import {flushSync} from 'react-dom';
    import {NluWeekdayClarification,ambiguousWeekday} from './src/NluWeekdayClarification';
    const root=createRoot(document.getElementById('root')); window.applied=[];
    window.canClarify=ambiguousWeekday;
    window.mountWeekday=(text,locale='es-MX')=>flushSync(()=>root.render(<NluWeekdayClarification key={text+locale}
      text={text} locale={locale} onApply={value=>window.applied.push(value)}/>));`;
  const bundle = await esbuild.build({
    stdin: {
      contents: source,
      resolveDir: root,
      sourcefile: "weekday-fixture.tsx",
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
    const page = await browser.newPage();
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    for (const [input, date, expected] of [
      [
        "Consulta mis citas del lunes",
        "2028-05-22",
        "Consulta mis citas del 2028-05-22",
      ],
      [
        "¿Qué tengo el próximo viernes?",
        "2028-05-19",
        "¿Qué tengo el 2028-05-19?",
      ],
      ["¿Qué tengo este lunes?", "2028-05-22", "¿Qué tengo 2028-05-22?"],
      [
        "¿Qué tengo el pasado viernes?",
        "2028-05-19",
        "¿Qué tengo el 2028-05-19?",
      ],
      [
        "Consulta disponibilidad del sábado",
        "2028-05-20",
        "Consulta disponibilidad del 2028-05-20",
      ],
      [
        "Agenda «📅 Visita» el martes a las 14:30 para revisar cuentas en oficina modalidad virtual",
        "2028-05-23",
        "Agenda «📅 Visita» el 2028-05-23 a las 14:30 para revisar cuentas en oficina modalidad virtual",
      ],
      [
        "Agenda visita el lunes sin hora para revisar facturas en oficina modalidad virtual",
        "2028-05-22",
        "Agenda visita el 2028-05-22 sin hora para revisar facturas en oficina modalidad virtual",
      ],
      ...["este lunes", "próximo lunes", "el próximo lunes"].map((day) => [
        `Agenda visita ${day} sin hora para revisar cuentas en oficina modalidad virtual`,
        "2028-05-22",
        "Agenda visita el 2028-05-22 sin hora para revisar cuentas en oficina modalidad virtual",
      ]),
      ...["", " libre", " ocupado"].map((availability) => [
        `Agenda visita el lunes todo el día${availability} para revisar cuentas en oficina modalidad virtual`,
        "2028-05-22",
        `Agenda visita el 2028-05-22 todo el día${availability} para revisar cuentas en oficina modalidad virtual`,
      ]),
    ]) {
      assert.equal(
        await page.evaluate((value) => window.canClarify(value), input),
        true,
        input,
      );
      await page.evaluate((value) => window.mountWeekday(value), input);
      const dateField = page.getByLabel("Fecha correspondiente");
      await dateField.waitFor();
      assert.equal(await dateField.inputValue(), "");
      const apply = page.getByRole("button", {
        name: "Usar instrucción completa",
      });
      assert.equal(await apply.isDisabled(), true);
      await dateField.fill(date);
      await page.getByText(expected, { exact: true }).waitFor();
      const count = await page.evaluate(() => window.applied.length);
      await apply.click();
      assert.equal(await page.evaluate(() => window.applied.length), count + 1);
      assert.equal(await page.evaluate(() => window.applied.at(-1)), expected);
    }
    const first = "Consulta mis citas del lunes";
    await page.evaluate((value) => window.mountWeekday(value, "en-US"), first);
    const english = page.getByLabel("Matching date");
    await english.waitFor();
    await english.fill("2028-05-23");
    await page
      .getByText("The date does not match the specified weekday.")
      .waitFor();
    assert.equal(
      await page
        .getByRole("button", { name: "Use complete instruction" })
        .isDisabled(),
      true,
    );
    await english.fill("2028-05-22");
    await page
      .getByText("Consulta mis citas del 2028-05-22", { exact: true })
      .waitFor();
    for (const invalid of [
      "Consulta mis citas del lunes y martes",
      "Consulta mis citas del lunes 2028-05-22",
      "Consulta disponibilidad del sábado y compra pan",
      "Agenda «Visita del lunes» el martes sin hora para revisar cuentas en oficina modalidad virtual",
      "Agenda «Visita a las tres» el martes sin hora para revisar cuentas en oficina modalidad virtual",
      "Agenda visita con Ana el lunes sin hora para revisar cuentas en oficina modalidad virtual",
      "Agenda visita este lunes a las tres para revisar cuentas en oficina modalidad virtual",
      "Agenda visita el lunes todo el día libre ocupado para revisar cuentas en oficina modalidad virtual",
      "Agenda una cita el lunes sin hora para revisar cuentas en oficina modalidad virtual",
      "Cancela la cita el lunes",
      "Agenda visita el lunes sin hora para revisar cuentas en oficina modalidad virtual; cancela otra cita",
    ])
      assert.equal(
        await page.evaluate((value) => window.canClarify(value), invalid),
        false,
        invalid,
      );
  } finally {
    await browser.close();
  }
});
