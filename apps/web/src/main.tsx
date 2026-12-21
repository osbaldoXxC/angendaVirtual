import { createRoot } from "react-dom/client";
import { AgendaApp } from "./AgendaApp";
import { createHttpNluTransport } from "./NluConversation";

const root = document.getElementById("root");
if (!root) throw new Error("Application root is unavailable");
const nluTransport =
  import.meta.env?.VITE_AGENDA_NLU_TEXT === "1"
    ? createHttpNluTransport()
    : undefined;
createRoot(root).render(<AgendaApp nluTransport={nluTransport} />);
