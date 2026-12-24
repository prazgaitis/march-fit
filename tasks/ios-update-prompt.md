# 2026-12-23 iPhone update prompt

Let the server ask people on an old iPhone build to update, and stop new mini-game types from breaking installed apps.

- [x] Send the build number with every request
- [x] Refuse builds below the minimum, and show an update screen in the app
- [x] Keep background Apple Health sync working on old builds
- [x] Show unknown mini-game types with the name and rules from the server
- [ ] Check that the Update button opens TestFlight on a phone

## Notes

- The minimum is `minimumApp.build` in `apps/web/lib/home/app-version.ts`. It starts at 7, the first build that sends its number, so nobody is asked to update yet.
- The server sends the link, so it can change to the App Store without an app update.
