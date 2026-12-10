import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  use: {
    baseURL: "http://127.0.0.1:4371",
    channel: process.env.LEARNFLOW_BROWSER_CHANNEL ?? "chromium",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "pnpm preview --host 127.0.0.1 --port 4371 --strictPort",
      url: "http://127.0.0.1:4371",
    },
    {
      command:
        "pnpm exec vite tests/browser --host 127.0.0.1 --port 4372 --strictPort",
      url: "http://127.0.0.1:4372",
    },
  ],
});
