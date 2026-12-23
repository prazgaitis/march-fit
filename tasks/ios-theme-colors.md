# Navy theme on every iPhone screen

**Date:** 2026-12-22

Mini-games and several other screens still used the system's grey cards, grey bars and grey text.

- [x] Mini-game list, Partner Week, Hunt Week and PR Week
- [x] Edit profile, invites, privacy, likes, members, forum post form, mention picker, moderation
- [x] Comment and forum reply bars
- [x] Muted text uses the theme colour everywhere
- [x] Likes and comments sheets no longer inherit the colour of the row that opened them

## Notes
- `MarchList` in `SignIn.swift` sets the page and card colours. Use it instead of `List` for new screens.
- Green and red still mean gained and lost. The second-place medal stays silver, and the gender headers keep their colours.
