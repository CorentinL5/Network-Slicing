import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.tsx";
import "./atelier.css";
import { LanguageProvider } from "./i18n/Language";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LanguageProvider><App /></LanguageProvider>
  </StrictMode>,
);

// Service workers require HTTPS or localhost. Development stays uncached.
if (import.meta.env.PROD && "serviceWorker" in navigator && window.isSecureContext) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register(new URL("sw.js", document.baseURI), { scope: "./" })
      .catch(() => { /* The studio remains usable without offline installation. */ });
  });
}
