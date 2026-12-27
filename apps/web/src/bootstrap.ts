import "./startup.css";
import { images } from "./brand-assets";

const screen = document.querySelector<HTMLElement>("#app-startup")!;
const root = document.querySelector<HTMLElement>("#root")!;
const bar = screen.querySelector("progress")!;
const status = screen.querySelector("p")!;
const retry = screen.querySelector("button")!;
const navigation = performance.getEntriesByType("navigation")[0] as
  PerformanceNavigationTiming | undefined;
const first = !navigation || navigation.type === "navigate";

function show() {
  screen.querySelector("img")!.src = images.mark;
  screen.hidden = false;
  root.inert = true;
}

function warmImages() {
  return new Promise<void>((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL("./preload.worker.ts", import.meta.url), {
        type: "module",
        name: "agenda-assets",
      });
    } catch {
      resolve();
      return;
    }
    const finish = () => {
      worker.terminate();
      resolve();
    };
    worker.onerror = finish;
    worker.onmessage = ({ data }) => {
      bar.max = data.total + 2;
      bar.value = data.done;
      if (data.done === data.total) finish();
    };
    stopWorker = finish;
  });
}
let stopWorker: (() => void) | undefined;
async function start() {
  if (first) show();
  const assets = first ? warmImages() : undefined;
  const sections = first
    ? import("./sections")
        .then((module) => module.preloadSections())
        .catch(() => undefined)
    : undefined;
  let timer: number | undefined;
  try {
    const app = await import("./main");
    if (first) {
      // Optional preloads must never trap the user on the splash.
      const budget = new Promise<void>((resolve) => {
        timer = window.setTimeout(resolve, 6000);
      });
      await Promise.race([Promise.all([assets, sections]), budget]);
      bar.value = bar.max - 1;
      status.textContent = "Verificando sesión…";
      await Promise.race([app.sessionChecked, budget]);
    }
    root.inert = false;
    screen.remove();
  } catch {
    show();
    status.textContent =
      "No se pudo iniciar la aplicación. Comprueba tu conexión.";
    bar.hidden = true;
    retry.hidden = false;
    retry.onclick = () => location.reload();
    retry.focus();
  } finally {
    clearTimeout(timer);
    stopWorker?.();
  }
}
void start();
