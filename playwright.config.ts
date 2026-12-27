import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  use: {
    baseURL: "http://127.0.0.1:4371",
    channel: process.env.LEARNFLOW_BROWSER_CHANNEL ?? "chromium",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npx vite preview --host 127.0.0.1 --port 4371 --strictPort",
    url: "http://127.0.0.1:4371",
    reuseExistingServer: !process.env.CI,
  },
});
