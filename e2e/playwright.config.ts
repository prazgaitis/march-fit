import { defineConfig, devices } from "@playwright/test";
import { existsSync } from "fs";
import { resolve } from "path";

const localSettings = resolve(__dirname, ".env.local");
if (existsSync(localSettings)) process.loadEnvFile(localSettings);

export default defineConfig({
  testDir: "./tests",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // One at a time, because the signed-in tests share an account.
  workers: 1,
  reporter: process.env.CI ? [["list"], ["github"]] : [["list"]],
  timeout: 60_000,
  expect: { timeout: 15_000 },

  use: {
    ...devices["Desktop Chrome"],
    baseURL: process.env.E2E_BASE_URL || "https://march.fit",
  },

  projects: [
    {
      name: "signed-out",
      testMatch: "signed-out.spec.ts",
      outputDir: "test-results/signed-out",
      use: { trace: "retain-on-failure", screenshot: "only-on-failure" },
    },
    {
      // The repository is public, and so are its uploaded test files. A trace
      // would hold the account's password, so this project records nothing.
      name: "signed-in",
      testMatch: "signed-in.spec.ts",
      outputDir: "test-results/signed-in",
      use: { trace: "off", screenshot: "off", video: "off" },
    },
  ],
});
