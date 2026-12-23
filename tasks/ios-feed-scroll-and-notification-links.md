# iPhone feed scroll and notification links

**Date:** 2026-12-22

Stories scroll away with the iPhone feed, and notifications open the thing they are about.

## Feed
- [x] Stories scroll away; the For You / All / Following bar stays pinned
- [x] Switching tabs while scrolled keeps the bar in place
- [x] The title scrolls away point for point with the feed and comes back the same way; the tab bar shrinks a little while it is gone
- [x] Swipe through a workout's photos and videos in the feed and on the workout page
- [x] Larger follow icon
- [x] Stories: tap the left or right edge to go back or forward; the middle still double-taps to like
- [x] Stories load once instead of once per tab

## Likes
- [x] Double-tapping a photo, video or story likes it and pops a heart where the finger landed
- [x] A second double tap shows the heart again but never unlikes
- [x] Like, comment, share and more icons are larger, closer together and aligned to the text; zero counts are hidden

## Notification links
- [x] Server fills in the missing workout and challenge
- [x] Web notification list uses the workout's own challenge
- [x] Tapping a push opens its item, with the list behind it

## Workout page
- [x] Laid out like a feed post, photo edge to edge, instead of a settings-style card

## Colours
- [x] Workout page, log form and edit form use the navy theme

## Notes
- Likes, comments and mini-game notices stored only a workout ID, and some comment likes only a comment ID. Clients assumed the current challenge, so anything from an earlier challenge failed to load.
- `notifications.getByUser` now resolves these on read, so old notifications work without a backfill. New followers link to the latest challenge both people joined.
- Fixing it on the server also fixes the installed app once deployed. Opening an item straight from a push needs a new build.
- A challenge that has not started yet is still rejected by the mobile API, so a "joined" notice for one will not open.
- The tab bar has no public way to shrink slightly, so the app scales the views inside the system bar. Recheck it after major iOS updates; if the bar cannot be found it simply stays full size.
- The feed draws its own title row because the system bar cannot follow a finger. Pushed pages still use the system bar.
- The feed API now sends `media` with every item. `photo` and `videoUrl` still carry the first one for installed apps.
