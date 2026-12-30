import { defineConfig } from "@playwright/test";

const db = new URL(process.env.DATABASE_URL ?? "http://invalid");
if (
  !["127.0.0.1", "localhost"].includes(db.hostname) ||
  !/^\/sprig_browser_[a-f0-9]{32}$/.test(db.pathname) ||
  db.search ||
  !db.protocol.startsWith("postgres") ||
  !process.env.DATA_DIR ||
  (process.env.STORAGE_DRIVER && process.env.STORAGE_DRIVER !== "local")
) {
  throw Error("Use a new local sprig_browser database and a disposable DATA_DIR");
}
const baseURL = "http://127.0.0.1:3409";
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  forbidOnly: !!process.env.CI,
  failOnFlakyTests: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["./e2e/require-tests.ts"]] : "list",
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
  use: {
    actionTimeout: 8000,
    baseURL,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    serviceWorkers: "block",
  },
  webServer: {
    command: "node scripts/browser-server.mjs",
    url: baseURL + "/api/health",
    reuseExistingServer: false,
    env: {
      PORT: "3409",
      HOSTNAME: "127.0.0.1",
      NEXT_PUBLIC_APP_ORIGIN: baseURL,
      BETTER_AUTH_URL: baseURL,
      OLLAMA_API_KEY: "",
      NTFY_URL: "",
      NTFY_TOPIC: "",
      VAPID_PUBLIC_KEY: "",
      VAPID_PRIVATE_KEY: "",
      STORAGE_DRIVER: "local",
      SCHEDULER: "node-cron",
    },
  },
});
