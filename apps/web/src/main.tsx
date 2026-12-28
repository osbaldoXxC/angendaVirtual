import { createRoot } from "react-dom/client";
import { AgendaApp } from "./AgendaApp";
import { createHttpNluTransport } from "./NluConversation";

const root = document.getElementById("root");
if (!root) throw new Error("Application root is unavailable");
const nluTransport =
  import.meta.env?.VITE_AGENDA_NLU_TEXT === "1"
    ? createHttpNluTransport()
    : undefined;
let ready: () => void;
export const sessionChecked = new Promise<void>((resolve) => {
  ready = resolve;
});
let checking = true;
let listener: ((busy: boolean) => void) | undefined;
export function watchSession(update: (busy: boolean) => void) {
  listener = update;
  update(checking);
}
function reportSession(busy = false) {
  if (!busy) ready();
  if (checking === busy) return;
  checking = busy;
  listener?.(busy);
}
createRoot(root).render(
  <AgendaApp nluTransport={nluTransport} onSessionChecked={reportSession} />,
);
