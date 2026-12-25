import { test, expect, type Page } from "@playwright/test";

/** Uses one standing account in a private test challenge. See e2e/README.md. */

const SETTINGS = ["E2E_USER_EMAIL", "E2E_USER_PASSWORD", "E2E_CHALLENGE_ID"] as const;

/** Exists only in the test challenge, so clean-up can't remove a real workout. */
const TEST_ACTIVITY = "E2E Completion";

const dashboardPath = `/challenges/${process.env.E2E_CHALLENGE_ID}/dashboard`;

test.beforeAll(() => {
  // GitHub passes a missing secret as an empty string.
  const missing = SETTINGS.filter((name) => !process.env[name]?.trim());
  if (missing.length > 0) {
    throw new Error(
      `Missing settings: ${missing.join(", ")}. Add them as GitHub Actions secrets, ` +
        "or to e2e/.env.local on your computer. See e2e/README.md.",
    );
  }
});

test.beforeEach(async ({ page }) => {
  await page.goto(`/sign-in?redirect_url=${encodeURIComponent(dashboardPath)}`);
  await page.getByLabel("Email", { exact: true }).fill(process.env.E2E_USER_EMAIL!);
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_USER_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  await expect(
    page,
    "Sign-in failed. Check E2E_USER_EMAIL and E2E_USER_PASSWORD, and that the account's email is confirmed.",
  ).not.toHaveURL((url) => url.pathname === "/sign-in", { timeout: 30_000 });
  await expect(
    page,
    "The dashboard didn't open. Check E2E_CHALLENGE_ID, and that the test account has joined that challenge.",
  ).toHaveURL((url) => url.pathname === dashboardPath);
});

test("opens the leaderboard and signs out", async ({ page }) => {
  await page.getByRole("link", { name: "Leaderboard", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Leaderboard" })).toBeVisible();
  await expect(page.getByText("(You)", { exact: true })).toBeVisible();

  await page.goto("/challenges");
  await expect(page.getByRole("heading", { level: 1, name: "Challenges" })).toBeVisible();
  await page.getByRole("button", { name: "User menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/");

  await page.goto("/challenges");
  await expect(page).toHaveURL((url) => url.pathname === "/sign-in");
});

test.describe("logging an activity", () => {
  test.describe.configure({ timeout: 120_000 });

  // Runs even when the test fails.
  test.afterEach(async ({ page }) => {
    const signedIn = new URL(page.url()).pathname !== "/sign-in";
    if (signedIn) await deleteTestActivities(page);
  });

  test("shows it on the profile, then deletes it", async ({ page }) => {
    // In case an earlier run was cut short.
    await deleteTestActivities(page);

    await page.goto(dashboardPath);
    await page.getByRole("button", { name: "Log activity", exact: true }).first().click();

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Log manual activity" })).toBeVisible();
    await dialog.getByRole("combobox").click();
    await dialog.getByRole("option", { name: TEST_ACTIVITY }).click();
    await dialog.getByRole("button", { name: "Log activity", exact: true }).click();
    // The heading celebrates the streak instead when a week is completed.
    await expect(
      dialog.getByRole("heading", { name: /Activity Logged!|-day streak!/ }),
    ).toBeVisible();

    await openMyActivities(page);
    await expect(testActivities(page)).toHaveCount(1);

    await deleteTestActivities(page);
    await expect(testActivities(page)).toHaveCount(0);
  });
});

function testActivities(page: Page) {
  return page
    .getByRole("article")
    .filter({ has: page.getByText(TEST_ACTIVITY, { exact: true }) });
}

async function openMyActivities(page: Page) {
  await page.goto(dashboardPath);
  const profile = await page
    .getByRole("link", { name: "Profile", exact: true })
    .getAttribute("href");
  await page.goto(`${profile}/activities`);
  await expect(
    page.getByRole("article").first().or(page.getByText("No activities logged yet.")),
  ).toBeVisible();
}

async function deleteTestActivities(page: Page) {
  await openMyActivities(page);
  while ((await testActivities(page).count()) > 0) {
    // Clicking the points opens the activity. The name and picture open the profile.
    await testActivities(page).first().getByText(/ pts$/).click();
    await page.waitForURL(/\/activities\/[^/]+$/);
    await page.getByRole("button", { name: "More options" }).click();
    await page.getByRole("menuitem", { name: "Delete activity" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete activity" }).click();
    await page.waitForURL((url) => url.pathname === dashboardPath);
    await openMyActivities(page);
  }
}
