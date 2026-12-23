import { test } from "@playwright/test";
import {
  expectSessionState,
  signIn,
  signOut,
  signUp,
} from "../helpers/auth";

const PASSWORD = process.env.E2E_USER_PASSWORD ?? "e2e-test-password-123";

test.describe("Authentication session flows", () => {
  test("new account has to confirm its email first", async ({ page }) => {
    const timestamp = Date.now();
    await signUp(page, {
      name: `E2E Auth ${timestamp}`,
      email: `delivered+e2e-auth-${timestamp}@resend.dev`,
      password: PASSWORD,
    });
    await expectSessionState(page, "anonymous");
  });

  test("user can sign in and sign out", async ({ page }) => {
    await signIn(page, {
      email: "e2e-runner@test.march.fit",
      password: PASSWORD,
    });
    await expectSessionState(page, "authenticated");

    await signOut(page);
    await expectSessionState(page, "anonymous");
  });
});
