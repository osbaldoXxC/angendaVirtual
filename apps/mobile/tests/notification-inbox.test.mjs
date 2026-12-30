import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "vitest";

const project = join(import.meta.dirname, "../../..");
const web = join(project, "apps/web");
const requireWeb = createRequire(join(web, "package.json"));
const esbuild = requireWeb("esbuild");
const { chromium } = requireWeb("playwright-core");
const shims = {
  "react-native": `
    export const StyleSheet = { create: styles => styles };
    export const View = ({children, style}) => <div hidden={style?.display === "none"}>{children}</div>;
    export const Text = ({children, accessibilityRole}) => <div role={accessibilityRole==="alert" ? "alert" : undefined}>{children}</div>;
    export const Pressable = ({children,onPress,disabled}) => <button onClick={onPress} disabled={disabled}>{children}</button>;
    const listeners=new Set();
    export const AppState = {currentState:"active",addEventListener: (_,cb) => {
      listeners.add(cb); return {remove(){listeners.delete(cb);}};
    }};
    window.appState=state=>{AppState.currentState=state; for(const cb of listeners) cb(state);};
    export const Platform = {OS: "ios"};
    export const Linking = {openSettings: async () => {}};
  `,
  "expo-crypto": `export const randomUUID = () => globalThis.crypto.randomUUID();`,
  "expo-constants": `export default {expoConfig:{extra:{eas:{projectId:"00000000-0000-4000-8000-000000000006"}}}};`,
  "expo-notifications": `
    export const setNotificationChannelAsync = async () => {};
    export const AndroidImportance = {DEFAULT:1};
    export const getPermissionsAsync = async () => window.waitPermission
      ? new Promise(resolve=>{window.finishPermission=()=>resolve({status:"granted"});})
      : {status:window.grantTestRegistration?"granted":"denied",canAskAgain:false};
    export const requestPermissionsAsync = async () => {window.systemRequests++;};
    export const getExpoPushTokenAsync = async () => {window.tokens++;
      if(window.grantTestRegistration) return {data:"ExpoPushToken[synthetic-registration]"};
      throw Error("Unexpected push token");};
  `,
  "./push-device-id": `export const getPushDeviceId = async () => "00000000-0000-4000-8000-000000000007";`,
  "./MyReminders": `export const MyReminders = () => null;`,
  "./ReceivedReminders": `export const ReceivedReminders = () => null;`,
  "./ReassignmentProposal": `export const ReassignmentProposal = () => null;`,
};
const fixture = `
  import {createRoot} from "react-dom/client";
  import {PushConsent} from "../mobile/src/PushConsent.tsx";
  import {NotificationInbox} from "../mobile/src/NotificationInbox.tsx";
  const id = "00000000-0000-4000-8000-000000000005";
  window.tokens = 0; window.systemRequests = 0; window.writes = [];
  window.failedPayloadReads = 0; window.detailStatus = 200; window.listStatus = 200;
  window.unauthorized = 0;
  const denied = (status) => ({status, ok:false, json() {window.failedPayloadReads++; return {title:"hidden-fixture"};}});
  let session = {
    read: async (path) => {
      if(window.paging){
        const item=n=>({id:"00000000-0000-4000-8000-"+String(n).padStart(12,"0"),kind:"ASSIGNMENT_CREATED",createdAt:"2026-06-01T12:00:00Z"});
        if(path==="/api/v1/notifications/"){
          const items=Array.from({length:50},(_,n)=>item(n+1));
          return {status:200,ok:true,json:async()=>({items,nextCursor:item(window.paging==="cursor"?49:50).id})};
        }
        if(path.startsWith("/api/v1/notifications/page/")){
          window.lastPage=path;
          if(window.paging==="denied")return denied(403);
          const items=window.paging==="repeat"?[item(50)]:window.paging==="unordered"?[item(52),item(51)]:[item(51)];
          return {status:200,ok:true,json:async()=>({items,nextCursor:null})};
        }
      }
      if (path === "/api/v1/notifications/") return window.listStatus === 200 ?
        {status:200, ok:true, json:async()=>({items:[{id,kind:"ASSIGNMENT_CREATED",createdAt:"2026-06-01T12:00:00Z"}],nextCursor:null})}
        : denied(window.listStatus);
      if(window.waitForDetail) return new Promise(resolve=>{window.finishDetail=()=>resolve({
        status:200,ok:true,json:async()=>{window.failedPayloadReads++;return {title:"hidden-fixture",startsAt:"2026-06-01T12:00:00Z"};}
      });});
      return window.detailStatus === 200
        ? {status:200, ok:true, json:async()=>({title:"Authorized fixture",startsAt:"2026-06-01T12:00:00Z"})}
        : denied(window.detailStatus);
    },
    write: async (path) => {
      window.writes.push(path);
      if(window.grantTestRegistration && path.endsWith("/register"))
        return new Promise(resolve=>{window.finishRegister=()=>resolve({status:204});});
      if(window.waitRevoke) return new Promise(resolve=>{window.finishRevoke=()=>resolve({status:401});});
      return { status:204 };
    },
  };
  window.switchSession=()=>{session={...session};window.show("en-US");};
  const onUnauthorized = () => {window.unauthorized++;};
  const root = createRoot(document.getElementById("app"));
  window.show = (locale) => root.render(<>
    {!window.hideConsent && <PushConsent {...{locale,session,onUnauthorized}}/>}
    <NotificationInbox {...{locale,session,onUnauthorized}}/>
  </>);
  window.show("en-US");
`;
const scenario =
  "inbox survives push denial and drops stale details on session change, background and revocation";
test(scenario, { timeout: 60000 }, async () => {
  const build = await esbuild.build({
    stdin: { contents: fixture, resolveDir: web, loader: "tsx" },
    jsx: "automatic",
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    plugins: [
      {
        name: "test-only-native-shims",
        setup(builder) {
          builder.onResolve(
            { filter: /^react(?:\/jsx(?:-dev)?-runtime)?$/ },
            (entry) => ({ path: requireWeb.resolve(entry.path) }),
          );
          builder.onResolve({ filter: /.*/ }, (entry) =>
            Object.hasOwn(shims, entry.path)
              ? { path: entry.path, namespace: "fixture" }
              : null,
          );
          builder.onLoad({ filter: /.*/, namespace: "fixture" }, (entry) => ({
            contents: shims[entry.path],
            loader: "tsx",
            resolveDir: web,
          }));
        },
      },
    ],
  });
  const browser = await chromium.launch({
    channel: "msedge",
    headless: true,
  });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.setDefaultTimeout(15000);
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("http://localhost:43119/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<div id="app"></div>',
      }),
    );
    await page.goto("http://localhost:43119");
    await page.addScriptTag({ content: build.outputFiles[0].text });
    await page
      .getByRole("button", { name: "Enable on this device", exact: true })
      .click();
    await page
      .getByText(
        "Permission was not granted. The internal inbox remains available.",
        { exact: true },
      )
      .waitFor();
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    const details = page.getByRole("button", {
      name: "View detail",
      exact: true,
    });
    await details.click();
    await page.getByText(/Authorized fixture/).waitFor();
    const refresh = page.getByRole("button", {
      name: "Refresh",
      exact: true,
    });
    await page.evaluate(() => window.switchSession());
    await details.waitFor({ state: "hidden" });
    assert.equal(await page.getByText(/Permission was not granted/).count(), 0);
    const enable = page.getByRole("button", {
      name: "Enable on this device",
      exact: true,
    });
    for (const change of ["session", "background"]) {
      await page.evaluate(() => {
        window.waitPermission = true;
        window.finishPermission = null;
      });
      await enable.click();
      await page.waitForFunction(() => !!window.finishPermission);
      if (change === "session") {
        await page.evaluate(() => window.switchSession());
      } else {
        await page.evaluate(() => window.appState("background"));
        await enable.waitFor({ state: "hidden" });
        await page.evaluate(() => window.appState("active"));
      }
      await page.waitForFunction(() =>
        Array.from(document.querySelectorAll("button")).some(
          (b) => b.textContent === "Enable on this device" && !b.disabled,
        ),
      );
      await page.evaluate(() => {
        window.waitPermission = false;
        window.finishPermission();
      });
      assert.equal(await page.evaluate(() => window.tokens), 0);
    }
    assert.equal(await page.getByText(/Authorized fixture/).count(), 0);
    assert.equal(await details.count(), 0);
    await refresh.click();
    await page.evaluate(() => {
      window.waitForDetail = true;
    });
    await details.click();
    await page.waitForFunction(() => !!window.finishDetail);
    await page.evaluate(() => window.appState("background"));
    await details.waitFor({ state: "hidden" });
    await page.evaluate(() => {
      window.waitForDetail = false;
      window.appState("active");
    });
    await refresh.click();
    await details.waitFor();
    await page.evaluate(() => window.finishDetail());
    await details.waitFor();
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    assert.equal(await page.getByText(/hidden-fixture/).count(), 0);
    assert.equal(await page.evaluate(() => window.failedPayloadReads), 0);
    await page.evaluate(() => {
      window.detailStatus = 403;
    });
    await details.click();
    await page
      .getByText("This notice is no longer available.", { exact: true })
      .waitFor();
    assert.equal(await details.count(), 0);
    assert.equal(
      await page.getByText(/Authorized fixture|hidden-fixture/).count(),
      0,
    );

    await page
      .getByRole("button", { name: "Disable on this device", exact: true })
      .click();
    await page
      .getByText(
        /Device registration disabled\. The internal inbox remains available/,
      )
      .waitFor();
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await details.waitFor();
    await page.evaluate(() => {
      window.listStatus = 403;
      window.show("es-MX");
    });
    await page.getByRole("button", { name: "Actualizar", exact: true }).click();
    await page
      .getByText("El buzón no está disponible.", { exact: true })
      .waitFor();
    assert.equal(
      await page
        .getByRole("button", { name: "Consultar detalle", exact: true })
        .count(),
      0,
    );
    assert.deepEqual(
      await page.evaluate(() => ({
        reads: window.failedPayloadReads,
        tokens: window.tokens,
        requests: window.systemRequests,
        writes: window.writes,
        unauthorized: window.unauthorized,
      })),
      {
        reads: 0,
        tokens: 0,
        requests: 0,
        writes: ["/api/v1/push-devices/revoke"],
        unauthorized: 0,
      },
    );
    await page.evaluate(() => {
      window.switchSession();
      window.waitRevoke = true;
    });
    await page
      .getByRole("button", { name: "Disable on this device", exact: true })
      .click();
    await page.waitForFunction(() => !!window.finishRevoke);
    await page.evaluate(() => window.switchSession());
    await enable.click();
    await page.getByText(/Permission was not granted/).waitFor();
    await page.evaluate(() => window.finishRevoke());
    assert.equal(await page.evaluate(() => window.unauthorized), 0);
    const more = page.getByRole("button", { name: "Load more", exact: true });
    for (const paging of ["ok", "repeat", "unordered", "cursor", "denied"]) {
      await page.evaluate((value) => {
        window.paging = value;
        window.detailStatus = 200;
        window.waitForDetail = false;
        window.lastPage = null;
      }, paging);
      await refresh.click();
      if (paging !== "cursor") {
        await more.waitFor();
        assert.equal(await details.count(), 50);
        await details.first().click();
        await page.getByText(/Authorized fixture/).waitFor();
        await more.click();
        assert.equal(
          await page.evaluate(() => window.lastPage),
          "/api/v1/notifications/page/00000000-0000-4000-8000-000000000050",
        );
      }
      if (paging === "ok") {
        await details.nth(50).waitFor();
        assert.equal(await details.count(), 51);
      } else {
        await page
          .getByText(
            paging === "denied"
              ? "The inbox is unavailable."
              : "Could not load the inbox.",
            { exact: true },
          )
          .waitFor();
        assert.equal(await details.count(), 0);
      }
      assert.equal(await more.count(), 0);
      assert.equal(
        await page.getByText(/Authorized fixture|hidden-fixture/).count(),
        0,
      );
    }
    assert.equal(await page.evaluate(() => window.failedPayloadReads), 0);
    assert.equal(await page.evaluate(() => window.tokens), 0);
    // The native screen relocks and can remount with the same transport while a
    // register write already reached the server. Revoke must wait for settlement.
    await page.evaluate(() => {
      window.grantTestRegistration = true;
      window.waitRevoke = false;
      window.writes = [];
    });
    await enable.click();
    await page.waitForFunction(() => !!window.finishRegister);
    await page.evaluate(() => {
      window.appState("background");
      window.hideConsent = true;
      window.show("en-US");
    });
    await enable.waitFor({ state: "hidden" });
    await page.evaluate(() => {
      window.appState("active");
      window.hideConsent = false;
      window.show("en-US");
    });
    const disable = page.getByRole("button", {
      name: "Disable on this device",
      exact: true,
    });
    await disable.waitFor();
    assert.equal(await disable.isDisabled(), true);
    assert.deepEqual(await page.evaluate(() => window.writes), [
      "/api/v1/push-devices/register",
    ]);
    await page.evaluate(() => window.finishRegister());
    await disable.click();
    await page.getByText(/Device registration disabled/).waitFor();
    assert.deepEqual(await page.evaluate(() => window.writes), [
      "/api/v1/push-devices/register",
      "/api/v1/push-devices/revoke",
    ]);
    assert.equal(await page.getByText(/Registration confirmed/).count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
