import { createRoot } from "react-dom/client";
import { AgendaApp } from "./AgendaApp";

const root = document.getElementById("root");
if (!root) throw new Error("Application root is unavailable");
createRoot(root).render(<AgendaApp />);
