/** Pixels per second the strip moves on its own. */
export const DRIFT = -22;

/** After a flick, ease the speed back to the drift. */
export function settle(velocity: number, seconds: number, drift: number) {
  return drift + (velocity - drift) * Math.exp(-2.5 * seconds);
}

/** Keep an offset within one set of photos: more than -span, at most 0. */
export function wrapOffset(offset: number, span: number) {
  if (span <= 0) return 0;
  return -(((-offset % span) + span) % span);
}
