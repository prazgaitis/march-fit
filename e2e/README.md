# Website tests

Playwright checks of the live site, run every night by `.github/workflows/e2e.yml`.

- `signed-out`: the public pages. Needs no settings. Pull requests that change these tests run it too.
- `signed-in`: signs in, opens the leaderboard and signs out, then logs an activity and deletes it.

No test creates an account, because new accounts have to confirm their email.

## Settings

Add these as GitHub Actions secrets, or to `e2e/.env.local` on your computer. Never commit them.

| Name | Value |
| --- | --- |
| `E2E_USER_EMAIL` | Email of the test account |
| `E2E_USER_PASSWORD` | Its password. Use a long one with only letters and digits, so GitHub can hide it in logs |
| `E2E_CHALLENGE_ID` | ID of the test challenge, from its web address |

The account is used only for these tests. It needs an inbox you can open, a confirmed email, a
password (not only Google), and no admin access.

The challenge is private and free, with an activity type called `E2E Completion`. Its settings are
in `scripts/challenge-data/e2e-testing.json`. Join it with the test account through an invite link.

## Running

```bash
pnpm --dir e2e install
e2e/node_modules/.bin/playwright install chromium
pnpm e2e --project=signed-out
pnpm e2e
```

`E2E_BASE_URL` points the tests at another address. The default is `https://march.fit`.
