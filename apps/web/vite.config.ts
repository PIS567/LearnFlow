import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";
import { offlineShell } from "./offline-build.ts";

export default defineConfig({
  plugins: [vue(), offlineShell()],
});
