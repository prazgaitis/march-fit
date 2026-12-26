# Activity posts and activity page

December 26, 2026. Make a workout easier to open from the feed, redesign the post and the activity page on web and iPhone, and show members a map of their own imported routes.

## To do

- [x] The whole post opens the activity; its links, buttons and media keep their own taps
- [x] iPhone opens the activity as a page with a back swipe instead of a sheet
- [x] Same layout on web and iPhone: author and time, title, main numbers, media, likes and comments, four equal actions
- [x] Activity page adds pace, heart rate and elevation, a points breakdown and the first comments
- [x] Save the route from Strava with new and updated imports
- [x] Send the route only to the person who recorded it, and remove it when the workout is deleted
- [x] Storybook examples under "Activity/Post", and matching Xcode previews in `ActivityPost.swift`
- [x] Privacy page mentions the route
- [ ] Try the taps on a phone (TestFlight build 12)
- [ ] Check the App Store privacy answers for location before build 12

## Notes

- `apps/web/lib/activity-summary.ts` decides the title, numbers and points breakdown for both apps. The iPhone app falls back to the sport name and points when an older server leaves them out.
- The website draws the route as an outline with no streets, so the location isn't sent to a map provider. The iPhone app uses Apple Maps.
- Routes appear only on the activity page, never in a feed. Workouts imported earlier have no route unless one was already saved or Strava sends an update.
- Checked in the simulator with sample data, in light and dark mode and against an older server's reply. Taps can't be automated on this machine.
