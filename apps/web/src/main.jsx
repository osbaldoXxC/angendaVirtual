import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

const messages = {
  "es-MX": {
    language: "Idioma",
    skipToContent: "Ir al contenido principal",
    title: "Agenda Virtual",
    heading: "Tu agenda, en un solo lugar",
    notice:
      "La agenda estará disponible cuando se complete la conexión segura.",
    english: "English",
    spanish: "Español",
  },
  "en-US": {
    language: "Language",
    skipToContent: "Skip to main content",
    title: "Virtual Agenda",
    heading: "Your schedule, in one place",
    notice:
      "Your schedule will be available when the secure connection is complete.",
    english: "English",
    spanish: "Español",
  },
};

function App() {
  const [locale, setLocale] = useState("es-MX");
  const text = messages[locale];
  function changeLanguage(event) {
    const next = event.target.value;
    setLocale(next);
    document.documentElement.lang = next;
    document.title = messages[next].title;
  }
  return (
    <div className="page">
      <a href="#main-content">{text.skipToContent}</a>
      <header>
        <span className="brand">{text.title}</span>
        <label>
          {text.language}
          <select value={locale} onChange={changeLanguage}>
            <option value="es-MX" lang="es-MX">{text.spanish}</option>
            <option value="en-US" lang="en-US">{text.english}</option>
          </select>
        </label>
      </header>
      <main id="main-content" tabIndex={-1}>
        <h1>{text.heading}</h1>
        <p>{text.notice}</p>
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
