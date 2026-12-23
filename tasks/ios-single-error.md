# 2026-12-22 One error message when the iPhone app can't load

- [x] Show the specific error in the full-screen message, and hide the bottom bar there

## Notes

- The bottom bar still shows errors on the sign-in screen and over content that has already loaded.

- `pnpm ios:device` now finds the phone with the Mac's built-in tools; its `awk` pattern needed GNU awk.
