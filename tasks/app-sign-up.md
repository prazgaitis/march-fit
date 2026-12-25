# Create an account in the app

**Date:** 2026-12-24

Apple asked for more information about version 1.0. The app could create an account with Google but
not with Apple, and had no sign-up link.

- [x] Continue with Apple creates an account, and keeps the name Apple shares
- [x] Readable name and username when the email address is hidden
- [x] "Create an account" on the sign-in screen, with name, email and password
- [x] Tell people without a challenge how to sign in on the website to join
- [ ] Register the sending domain for Apple's private email relay
- [ ] Try Apple sign-up on a phone, with and without Hide My Email

## Notes

- Apple gives the name only the first time. If that's missed, the account is called "New member" until it's changed in Settings.
- A member who picks Hide My Email gets a second, empty account, because the address doesn't match.
- Deleting an account still doesn't revoke Sign in with Apple. That needs a key from the developer portal.
