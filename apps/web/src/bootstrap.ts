import { enableInitialData } from "./preload-data";
import "./startup.css";
import { readTheme } from "./theme-preference";
import { images } from "./brand-assets";

const screen = document.querySelector<HTMLElement>("#app-startup")!;
const root = document.querySelector<HTMLElement>("#root")!;
const bar = screen.querySelector("progress")!;
const status = screen.querySelector("p")!;
const retry = screen.querySelector("button")!;
const navigation = performance.getEntriesByType("navigation")[0] as
  PerformanceNavigationTiming | undefined;
const first = !navigation || navigation.type === "navigate";

const minimumVisibleMs = 2000;
let hideAfter = 0;
function show() {
  if (!screen.isConnected) document.body.prepend(screen);
  const theme = readTheme();
  const sky =
    theme === "dark" ||
    (theme === "auto" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches)
      ? images.dawn
      : images.night;
  screen.style.setProperty("--startup-sky", 'url("' + sky + '")');
  const ari = screen.querySelector("img")!;
  ari.onerror = () => {
    ari.onerror = null;
    ari.src = images.mark;
  };
  if (!ari.hasAttribute("src")) ari.src = images.ari;
  screen.hidden = false;
  root.inert = true;
  hideAfter = performance.now() + minimumVisibleMs;
  requestAnimationFrame(() => {
    if (screen.isConnected) hideAfter = performance.now() + minimumVisibleMs;
  });
  return sky;
}

function warmImages(sky: string) {
  try {
    const worker = new Worker(new URL("./preload.worker.ts", import.meta.url), {
      type: "module",
      name: "agenda-assets",
    });
    const stop = () => worker.terminate();
    worker.onerror = stop;
    worker.onmessage = ({ data }) => {
      if (!started) {
        bar.max = data.total + 1;
        bar.value = data.done;
      }
      if (data.done === data.total) stop();
    };
    worker.postMessage(sky);
  } catch {
    // Optional public artwork can still load on demand.
  }
}

let started = false;
let delayed: number | undefined;
function sessionChanged(checking: boolean) {
  window.clearTimeout(delayed);
  if (checking) {
    if (started && document.visibilityState === "hidden") return;
    if (screen.hidden || !screen.isConnected) {
      // Fast session renewals need no visual interruption.
      delayed = window.setTimeout(() => {
        bar.removeAttribute("value");
        show();
      }, 250);
    }
    return;
  }
  finishWhenDue();
}

// Count the load itself towards the minimum. A later session check cancels
// this timer so a previous success can never reveal a still-locked screen.
function finishWhenDue() {
  const remaining = hideAfter - performance.now();
  if (remaining > 0) {
    delayed = window.setTimeout(finishWhenDue, Math.ceil(remaining));
    return;
  }
  started = true;
  root.inert = false;
  screen.remove();
}

async function start() {
  if (first) {
    const sky = show();
    enableInitialData();
    warmImages(sky);
  }
  try {
    const app = await import("./main");
    app.watchSession(sessionChanged);
    // Keep optional downloads out of the path to the first interactive view.
    if (first)
      void import("./sections")
        .then((module) => module.preloadSections())
        .catch(() => undefined);
  } catch {
    window.clearTimeout(delayed);
    show();
    status.textContent =
      "No se pudo iniciar la aplicación. Comprueba tu conexión.";
    bar.hidden = true;
    retry.hidden = false;
    retry.onclick = () => location.reload();
    retry.focus();
  }
}
void start();
