import { expect, test } from "vitest";

import { armOutline, MOTIONS, type Point, REST } from "@/components/brand/ribbon-motion";

const STEP = 1 / 240;

/** Distance from a point to the closest edge of an outline. */
function toOutline(p: Point, outline: Point[]) {
  let best = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const length = dx * dx + dy * dy;
    const t = length
      ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length))
      : 0;
    best = Math.min(best, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
  }
  return best;
}

test.each(Object.entries(MOTIONS))("%s moves without jumps and ends on the logo", (_, motion) => {
  const end = motion.duration ?? 3.4;
  for (const right of [false, true]) {
    const outline = (t: number) => {
      const frame = motion.frame(t);
      return armOutline(right ? frame.right : frame.left, right).points;
    };
    let before = outline(0);
    for (let t = STEP; t <= end; t += STEP) {
      const now = outline(t);
      expect(now.flat().every(Number.isFinite)).toBe(true);
      const move = Math.max(...now.map((p) => toOutline(p, before)));
      // Fast swings move about 17 units in a step; a glitch moves far more.
      expect(move, `at ${t.toFixed(2)}s`).toBeLessThan(20);
      before = now;
    }
    if (motion.duration === null) continue;
    const logo = armOutline(REST.left, right).points;
    const drift = Math.max(...outline(motion.duration).map((p) => toOutline(p, logo)));
    expect(drift).toBeLessThan(1);
  }
});
