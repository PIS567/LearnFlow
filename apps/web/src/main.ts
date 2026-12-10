import { createApp } from "vue";
import tokens from "@learnflow/ui-tokens/tokens.json";
import glassLight from "../../../themes/glass-light/theme.json";
import App from "./App.vue";
import "./style.css";
import "./library.css";

const systemAppearance = window.matchMedia("(prefers-color-scheme: dark)");
const root = document.documentElement.style;

function applyAppearance() {
  const appearance = systemAppearance.matches ? "dark" : "light";
  root.colorScheme = appearance;
  for (const [key, value] of Object.entries(glassLight.palette[appearance])) {
    root.setProperty(`--${key}`, value);
  }
}

root.setProperty("--font", tokens.typography.family);
applyAppearance();
systemAppearance.addEventListener("change", applyAppearance);
createApp(App).mount("#app");
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  const showCacheError = () => {
    document.getElementById("offline-error")?.removeAttribute("hidden");
  };
  navigator.serviceWorker
    .register("./sw.js")
    .then((registration) => {
      function watchInstallation() {
        const worker = registration.installing;
        worker?.addEventListener("statechange", () => {
          if (worker.state === "redundant" && !registration.active)
            showCacheError();
        });
      }
      watchInstallation();
      registration.addEventListener("updatefound", watchInstallation);
    })
    .catch(showCacheError);
}
