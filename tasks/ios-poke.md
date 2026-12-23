# iPhone poke animation and workout amount

**Date:** 2026-12-22

Poking someone should feel like a poke. The log and edit forms show the unit next to the number.

- [x] A finger jabs the member's avatar twice; the avatar is shoved and wobbles back
- [x] Haptics land with each jab, the second one sharper
- [x] With Reduce Motion on, only the haptics play
- [x] Unit label sits on the same row as the amount

## Notes
- Lives in `PokeableAvatar` in `Participants.swift`. It plays on tap; if the poke fails to send, the usual error alert follows.
