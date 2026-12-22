import { defineConfig } from "@playwright/test";

const port = Number(process.env.ISSUELORE_TEST_PORT ?? 4173);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./test/browser",
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [
    ["list"],
    ["json", { outputFile: process.env.PW_JSON ?? "test-results/playwright.json" }],
  ],
  use: {
    baseURL,
    headless: true,
    trace: "off",
    screenshot: "off",
    video: "off",
  },
  webServer: {
    command: "node test/browser/server.mjs",
    url: baseURL,
    reuseExistingServer: false,
    timeout: 20_000,
  },
});
