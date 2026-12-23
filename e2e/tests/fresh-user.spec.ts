import { test, expect } from "@playwright/test";
import { signUp } from "../helpers/auth";

const CHALLENGE_ID = process.env.E2E_CHALLENGE_ID!;
const INVITE_CODE = process.env.E2E_CHALLENGE_INVITE_CODE!;
const PASSWORD = process.env.E2E_USER_PASSWORD ?? "e2e-test-password-123";

test.describe("Fresh user flow", () => {
  test.skip(!CHALLENGE_ID, "E2E_CHALLENGE_ID not set");
  test.skip(!INVITE_CODE, "E2E_CHALLENGE_INVITE_CODE not set");

  const timestamp = Date.now();
  const email = `delivered+e2e-fresh-${timestamp}@resend.dev`;
  const name = `E2E Fresh ${timestamp}`;

  test("sign up from an invite", async ({
    page,
  }) => {
    // -----------------------------------------------------------
    // 1. Navigate to the invite page (unauthenticated)
    // -----------------------------------------------------------
    await page.goto(
      `/challenges/${CHALLENGE_ID}/invite/${INVITE_CODE}`
    );
    await page.waitForLoadState("networkidle");

    // The invite page should show the challenge name and a CTA
    await expect(
      page.getByText(/e2e test challenge/i).first()
    ).toBeVisible({ timeout: 15_000 });

    // Since we're not signed in, it should show "Sign Up to Join"
    const signUpLink = page.getByRole("link", {
      name: /sign up to join/i,
    });
    await expect(signUpLink).toBeVisible();

    // -----------------------------------------------------------
    // 2. Sign up via the link (which includes redirect_url back to invite)
    // -----------------------------------------------------------
    await signUpLink.click();
    await page.waitForURL(/\/sign-up/, { timeout: 10_000 });

    // They're asked to confirm their email before they can join
    await signUp(page, { name, email, password: PASSWORD });
  });
});
