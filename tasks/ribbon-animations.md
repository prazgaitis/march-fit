# 2026-12-22 Ribbon M animations

Give the holding-hands M a different motion for each moment, on the web and iPhone.

- [x] Hand slap on the home, join and sign-in screens
- [x] Fist bump after logging a workout
- [x] High five after paying, joining, or connecting Apple Health
- [x] Secret handshake for each full week of a streak and at the end of the recap
- [x] Missed high five on error and not-found screens
- [x] Keep the walk for loading
- [x] Remove the glow behind the public web pages

## Notes

- The M is drawn in code, not video. `apps/web/components/brand/ribbon-motion.ts` holds the poses and timing; `apps/ios/MarchFit/RibbonMotion.swift` is a port. Change both together. `RibbonMotionTest --dump` prints the Swift outlines for comparing.
- Motions play once and end on the plain logo. Reduced motion shows the plain logo.
- Penalties never celebrate.
- Joining and paying happen on the web, so iPhone uses the high five for connecting Apple Health.
- After a free join the high five fills the screen, because the phone's Join button sits in a fixed bar away from the panel.
