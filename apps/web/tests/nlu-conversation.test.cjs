const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const esbuild=require('esbuild');
const {chromium}=require('playwright');

test('individual proposals, overlap and session cleanup',async()=>{
  const root=path.resolve(__dirname,'..');
  const source=`import React from 'react'; import {createRoot} from 'react-dom/client';
    import {NluConversation} from './src/NluConversation';
    window.calls=[];
    const view={proposalId:'11111111-1111-4111-8111-111111111111',expiresAt:Date.now()+60000,
      action:'CREATE_EVENT',scope:'OWN',fields:{title:'Cita ficticia',reason:'prueba',place:'oficina',modality:'VIRTUAL',startsAt:'2028-05-20T14:30:00-06:00',timeZone:'America/Guatemala',visibility:'PRIVATE',priority:'NORMAL'}};
    const transport={prepare:async (input,signal)=>{
      window.calls.push(['prepare',input,signal.aborted]);
      if(input.text.startsWith('Cancela')) return {status:'review',views:[{proposalId:view.proposalId,expiresAt:view.expiresAt,action:'CANCEL_EVENT',scope:'OWN',title:'Visita ficticia',startsAt:view.fields.startsAt,timeZone:view.fields.timeZone}]};
      if(input.text.includes('delegada')) return {status:'review',views:[{...view,scope:'DELEGATED',fields:{...view.fields,visibility:'SHARED'}}]};
      return {status:'review',views:[view]};
    },
      click:async (event)=>{window.calls.push(['click',event]);return event.action==='confirm' ? {status:'overlap',confirmationToken:'a'.repeat(64)} : {status:'created'}},
      close:()=>window.calls.push(['close'])};
    const root=createRoot(document.getElementById('root'));
    window.mount=(session,locale='es-MX')=>root.render(<NluConversation transport={transport} sessionKey={session} locale={locale} onClose={()=>{}} onUnauthorized={()=>{}}/>);
    window.mount('session-a');`;
  const bundle=await esbuild.build({stdin:{contents:source,resolveDir:root,sourcefile:'fixture.tsx',loader:'tsx'},bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic'});
  const browser=await chromium.launch({headless:true});
  try {
    const page=await browser.newPage(); await page.setContent('<div id="root"></div>');
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.getByLabel('Instrucción en español').fill('Crea una cita ficticia');
    await page.getByLabel('Zona horaria IANA').fill('America/Guatemala');
    await page.getByLabel('Visibilidad de citas nuevas').selectOption('PRIVATE');
    await page.getByRole('button',{name:'Revisar instrucción'}).click();
    await page.getByRole('heading',{name:'Crear cita: Cita ficticia'}).waitFor();
    await page.getByText('Mi agenda',{exact:true}).waitFor();
    assert.doesNotMatch(await page.locator('article').innerText(), /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/i);
    assert.equal(await page.evaluate(()=>window.calls.filter(c=>c[0]==='click').length),0);
    await page.getByRole('button',{name:'Confirmar esta propuesta'}).click();
    await page.getByRole('button',{name:'Confirmar este cruce'}).waitFor();
    assert.equal(await page.evaluate(()=>window.calls.filter(c=>c[0]==='click').length),1);
    await page.getByRole('button',{name:'Confirmar este cruce'}).click();
    await page.getByText('Operación aplicada.').waitFor();
    assert.deepEqual(await page.evaluate(()=>window.calls.filter(c=>c[0]==='click').map(c=>c[1].action)),['confirm','confirm-overlap']);
    await page.getByLabel('Instrucción en español').fill('Cancela mi cita');
    await page.getByLabel('Zona horaria IANA').fill('');
    await page.getByLabel('Visibilidad de citas nuevas').selectOption('');
    await page.getByRole('button',{name:'Revisar instrucción'}).click();
    await page.getByRole('heading',{name:'Cancelar cita: Visita ficticia'}).waitFor();
    await page.getByText('Mi agenda',{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.calls.filter(c=>c[0]==='prepare').at(-1)[1].controls),[]);
    await page.evaluate(()=>window.mount('session-b'));
    await page.waitForFunction(()=>!document.body.textContent.includes('Visita ficticia'));
    assert.equal(await page.getByLabel('Instrucción en español').inputValue(),'');
    await page.getByLabel('Instrucción en español').fill('Crea una cita delegada');
    await page.getByRole('button',{name:'Revisar instrucción'}).click();
    await page.getByRole('heading',{name:'Crear cita: Cita ficticia'}).waitFor();
    await page.getByText('Agenda delegada seleccionada',{exact:true}).waitFor();
    assert.doesNotMatch(await page.locator('article').innerText(), /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/i);
    await page.evaluate(()=>window.mount('session-b','en-US'));
    await page.getByRole('heading',{name:'Create appointment: Cita ficticia'}).waitFor();
    await page.getByText('Selected delegated calendar',{exact:true}).waitFor();
    await page.getByLabel('Instruction in Spanish').fill('Crea una cita ficticia');
    await page.getByRole('button',{name:'Review instruction'}).click();
    await page.getByText('My calendar',{exact:true}).waitFor();
    await page.evaluate(()=>window.mount('session-b'));
    await page.getByLabel('Instrucción en español').fill('Texto privado ficticio');
    await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true}); document.dispatchEvent(new Event('visibilitychange'));});
    await page.waitForFunction(()=>document.querySelector('textarea').value==='');
  } finally {await browser.close();}
});
