# 2026-12-22 Home page photo strip

A slow row of members' photos from March 2026 along the bottom of the logged-out home page.

- [x] Drifts on its own; drag, flick or scroll sideways to move it
- [x] Pauses under the mouse; no drift with reduced motion
- [x] Photos that fail to load drop out; no strip when the image host isn't configured
- [ ] Get an OK from the people shown before merging

## Notes

- `components/site/photo-strip.tsx` lists image IDs only. The files stay on the image host, because this repo is public.
