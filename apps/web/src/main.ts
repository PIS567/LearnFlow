import { createApp } from "vue";
import tokens from "@learnflow/ui-tokens/tokens.json";
import App from "./App.vue";
import { router } from "./router";
import { initTheme } from "./theme";
import "./style.css";
import "./library.css";
import "./shell.css";
import "./projects.css";
import "./organic.css";
document.documentElement.style.setProperty("--font", tokens.typography.family);
initTheme();
createApp(App).use(router).mount("#app");
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  const message = (text: string) => {
    const el = document.getElementById("offline-error");
    if (el) {
      el.textContent = text;
      el.hidden = false;
    }
  };
  navigator.serviceWorker
    .register("/sw.js", { scope: "/" })
    .then((reg) => {
      const ready = () =>
        message("新版本已准备好，关闭全部 LearnFlow 页面后重开即可更新。");
      if (reg.waiting) ready();
      function track() {
        const worker = reg.installing;
        worker?.addEventListener("statechange", () => {
          if (
            worker.state === "installed" &&
            navigator.serviceWorker.controller
          )
            ready();
          if (worker.state === "redundant")
            message(
              reg.active
                ? "离线页面更新失败，当前版本仍可使用。联网刷新后重试。"
                : "首次缓存失败，请联网刷新后重试。",
            );
        });
      }
      track();
      reg.addEventListener("updatefound", track);
    })
    .catch(() => message("离线页面注册失败，请联网刷新后重试。"));
}
