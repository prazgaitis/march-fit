# See every M animation

December 26, 2026. A hidden way to see all of the logo's animations in the iPhone app.

- [x] Five taps on the version number in Settings open them full screen
- [x] Each tap plays the next one, with a tap you can feel when the hands meet
- [ ] Try the taps on a phone

## Notes

- `VersionRow` and `RibbonGallery` are in `RibbonMark.swift`. The gallery uses `RibbonMotion.allCases`, so a new motion shows up by itself.
- With Reduce Motion on, the gallery shows the plain logo, as everywhere else.
