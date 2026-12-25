import { test, expect } from "@playwright/test";

/** Public pages. Nothing here submits a form or creates an account. */

test("home page leads to sign-up", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "March Fitness" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();

  await page
    .getByRole("main")
    .getByRole("link", { name: /^(Join |Create an account)/ })
    .click();

  // With a challenge open to join, its page comes before the sign-up form.
  const signUpToJoin = page.getByRole("link", { name: "Sign up to join" });
  const signUpForm = page.getByRole("heading", { name: "Create your account" });
  await expect(signUpToJoin.or(signUpForm)).toBeVisible();
  if (await signUpToJoin.isVisible()) {
    const challengePath = new URL(page.url()).pathname;
    await signUpToJoin.click();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === "/sign-up" && url.searchParams.get("redirect_url") === challengePath,
    );
  }
  await expect(signUpForm).toBeVisible();
});

test("sign-in page is ready to use", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  // The form stays disabled until the page has checked for a session.
  await expect(page.getByLabel("Email", { exact: true })).toBeEnabled();
  await expect(page.getByLabel("Password", { exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: /^Continue with Google/ })).toBeEnabled();

  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page.getByRole("heading", { name: "Forgot your password?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send reset link" })).toBeEnabled();
});

test("sign-up page is ready to use", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByRole("link", { name: "Sign up", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).toBeEnabled();
  await expect(page.getByLabel("Email", { exact: true })).toBeEnabled();
  await expect(page.getByLabel("Password", { exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Create account" })).toBeEnabled();
  await expect(page.getByRole("button", { name: /^Continue with Google/ })).toBeEnabled();
});

test("Google sign-in opens Google", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: /^Continue with Google/ }).click();
  await page.waitForURL((url) => url.hostname === "accounts.google.com", {
    waitUntil: "commit",
  });
});

test("private pages ask visitors to sign in", async ({ page }) => {
  await page.goto("/challenges");
  await expect(page).toHaveURL(
    (url) => url.pathname === "/sign-in" && url.searchParams.get("redirect_url") === "/challenges",
  );
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
});

test("a broken invite link explains itself", async ({ page }) => {
  await page.goto("/challenges/unknown/invite/not-a-real-code");
  await expect(
    page.getByRole("heading", { name: /This invite link doesn.t work/ }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "See challenges" })).toBeVisible();
});
