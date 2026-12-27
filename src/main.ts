import { createApp } from "vue";
import App from "./App.vue";
import { router } from "./router";
import { initTheme } from "./theme";
import "./styles/base.css";
import "./styles/components.css";
import "./styles/shell.css";
import "./styles/projects.css";
import "./styles/app.css";

document.documentElement.style.setProperty(
  "--font",
  "Inter, 'PingFang SC', 'Microsoft YaHei', sans-serif",
);
initTheme();
createApp(App).use(router).mount("#app");
