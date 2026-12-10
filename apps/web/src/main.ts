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
  navigator.serviceWorker.register("./sw.js").catch(() => {
    document.getElementById("offline-error")?.removeAttribute("hidden");
  });
}
