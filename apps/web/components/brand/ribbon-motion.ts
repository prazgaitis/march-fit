/**
 * Geometry and timing for the holding-hands M, without any drawing.
 * apps/ios/MarchFit/RibbonMotion.swift is a port of this file; change both together.
 *
 * Each figure is a leg and an arm in a 176 x 164 box. The right figure is a
 * mirror of the left, so poses are always written from the left one's side.
 */
export type Point = [number, number];

export type Pose = {
  /** Foot and shoulder offsets. */
  fx?: number;
  fy?: number;
  sx?: number;
  sy?: number;
  /** Hand offset, on top of the shoulder's. */
  hx?: number;
  hy?: number;
  /** Arm angle in degrees; -90 is straight up. Left out, the arm rests in the logo pose. */
  angle?: number;
  /** How far the hand trails the arm, in degrees. */
  bend?: number;
  /** Space kept between the hand and the middle of the M. */
  gap?: number;
  /** 0 is an open hand, 1 a fist. */
  fist?: number;
};

/** `lift` is how far the front hand is from the back one; its shadow spreads with it. */
export type Frame = { left: Pose; right: Pose; lift: number };

export type Hit = { at: number; x: number; y: number; angles: number[] };

export type RibbonMotion = "slap" | "bump" | "highfive" | "handshake" | "miss" | "stride";

const WIDTH = 176;
const HALF = 20.5;
const DEG = Math.PI / 180;

const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const direction = (degrees: number): Point => [Math.cos(degrees * DEG), Math.sin(degrees * DEG)];
const add = (p: Point, u: Point, k: number): Point => [p[0] + u[0] * k, p[1] + u[1] * k];
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function bezier(a: Point, b: Point, c: Point, d: Point, t: number): Point {
  const u = 1 - t;
  const at = (i: 0 | 1) =>
    u * u * u * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t * t * t * d[i];
  return [at(0), at(1)];
}

const place =
  (right: boolean) =>
  ([x, y]: Point): Point => [right ? WIDTH - x : x, y];

/** The leg as [corner start, corner, corner end] triples; corners are quadratic curves. */
export function legCorners(pose: Pose, right: boolean): [Point, Point, Point][] {
  const { fx = 0, fy = 0, sx = 0, sy = 0 } = pose;
  const bottom = 164 + fy;
  const top = 35 + sy;
  const edge = (side: number, y: number) =>
    mix(HALF + sx, HALF + fx, (y - top) / (bottom - top)) + side * HALF;
  const p = place(right);
  const [a, b] = [5, 18.5];
  return [
    [p([edge(-1, top + a), top + a]), p([edge(-1, top), top]), p([edge(-1, top) + a, top])],
    [p([edge(1, top) - a, top]), p([edge(1, top), top]), p([edge(1, top + a), top + a])],
    [
      p([edge(1, bottom - b), bottom - b]),
      p([edge(1, bottom), bottom]),
      p([edge(1, bottom) - b, bottom]),
    ],
    [
      p([edge(-1, bottom) + b, bottom]),
      p([edge(-1, bottom), bottom]),
      p([edge(-1, bottom - b), bottom - b]),
    ],
  ];
}

/** The arm's outline, plus `fold`: 1 in the logo pose, 0 with the arm straight up. */
export function armOutline(pose: Pose, right: boolean): { points: Point[]; fold: number } {
  const { sx = 0, sy = 0, hx = 0, hy = 0, bend = 0, gap = 0, fist = 0 } = pose;
  const rest: Point = right ? [49, 71] : [54, 68];
  const restAngle = Math.atan2(rest[1], rest[0]) / DEG;
  const restReach = Math.hypot(rest[0], rest[1]);
  const wanted = Math.min(pose.angle ?? restAngle, restAngle);
  // Leaning outward is the mirror image of leaning inward.
  const outward = wanted < -90;
  const angle = outward ? -180 - wanted : wanted;
  const fold = clamp((angle + 90) / (restAngle + 90));

  const anchor: Point = [mix(HALF, 34, fold), 30];
  const aim = direction(angle);
  let reach = restReach;
  if (!outward) {
    // Stretch a little on the way up so the hands can meet over the middle.
    reach *= 1 + 0.3 * Math.sin(Math.PI * clamp(fold / 0.56));
    if (aim[0] > 0.05) reach = Math.min(reach, ((right ? 83 : 88) - gap - anchor[0]) / aim[0]);
  }

  const shift = ([x, y]: Point): Point => [x + sx, y + sy];
  const hand = shift([anchor[0] + aim[0] * reach + hx, anchor[1] + aim[1] * reach + hy]);
  const from = shift(anchor);
  const heading =
    Math.atan2(hand[1] - from[1], hand[0] - from[0]) / DEG +
    bend * clamp(reach / restReach) ** 2 * (outward ? -1 : 1);
  const u = direction(heading);
  const radius = HALF * (1 + 0.16 * fist);
  const upper = add(hand, [u[1], -u[0]], radius);
  const lower = add(hand, [-u[1], u[0]], radius);

  const start = shift([0, 43]);
  const inner = shift([mix(41, 22, fold * fold), 43]);
  const lean = direction(mix(-90, 0, fold));
  const crown =
    fold === 1
      ? shift([23, 0])
      : add(add(inner, [lean[1], -lean[0]], mix(41, 43, fold)), lean, mix(24, 0, fold));
  const toCrown = distance(crown, start);
  const toUpper = distance(upper, crown);
  const toLower = distance(lower, inner);
  const under = direction(mix(-90, 40, fold));

  const split = 0.3;
  const rim = (t: number) =>
    t < split
      ? bezier(
          start,
          add(start, [0, -1], toCrown * 0.574),
          add(crown, lean, toCrown * -0.349),
          crown,
          t / split,
        )
      : bezier(
          crown,
          add(crown, lean, toUpper * 0.18),
          add(upper, u, toUpper * -0.375),
          upper,
          (t - split) / (1 - split),
        );
  // The near edge folds over the front of the leg, whatever the arm is doing.
  const hem = (t: number) =>
    t < split
      ? bezier(
          start,
          [start[0] + mix(11, 5, fold), start[1] - 5],
          [inner[0] - mix(11, 8, fold), inner[1] - mix(5, 7, fold)],
          inner,
          t / split,
        )
      : bezier(
          inner,
          add(inner, under, toLower * 0.2),
          add(lower, u, toLower * -0.4),
          lower,
          (t - split) / (1 - split),
        );

  const points: Point[] = [];
  const steps = 28;
  const cap = 14;
  for (let i = 0; i <= steps; i++) points.push(rim(i / steps));
  for (let i = 1; i < cap; i++) {
    points.push(add(hand, direction(heading - 90 + (180 * i) / cap), radius));
  }
  for (let i = steps; i >= 0; i--) points.push(hem(i / steps));

  const p = place(right);
  return {
    points: points.map((q) => p(outward ? [2 * (HALF + sx) - q[0], q[1]] : q)),
    fold,
  };
}

/* Timing. Times are seconds from the start of the motion. */

type Ease = "inOut" | "in" | "out";
type Key = [time: number, value: number, ease?: Ease];

function ease(kind: Ease, x: number) {
  if (kind === "in") return x ** 3;
  if (kind === "out") return 1 - (1 - x) ** 3;
  return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
}

function track(t: number, keys: Key[]): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [time, value, kind = "inOut"] = keys[i];
    if (t > time) continue;
    const [before, from] = keys[i - 1];
    return mix(from, value, ease(kind, (t - before) / (time - before)));
  }
  return keys[keys.length - 1][1];
}

/** A wobble that starts at `at` and dies away. */
const ring = (t: number, at: number, hz: number, damping: number) =>
  t < at ? 0 : Math.exp(-damping * (t - at)) * Math.sin((t - at) * hz * 2 * Math.PI);

/** Up and back down between `a` and `b`. */
const bump = (t: number, a: number, b: number) =>
  t <= a || t >= b ? 0 : Math.sin((Math.PI * (t - a)) / (b - a));

/** A loose wrist: the hand points where the arm was a moment ago. */
function swing(t: number, keys: Key[]) {
  const angle = track(t, keys);
  return { angle, bend: clamp(0.75 * (track(t - 0.05, keys) - angle), -30, 30) };
}

/** Past both arms' resting angles, so each one stops exactly at the logo pose. */
const DOWN = 56;

const OVERHEAD = [-150, -120, -90, -60, -30];
const AROUND = [-112, -90, -68, 68, 90, 112];

type Motion = {
  /** Seconds, or null for a loop. */
  duration: number | null;
  hits: Hit[];
  frame: (t: number) => Frame;
};

export const MOTIONS: Record<RibbonMotion, Motion> = {
  /** One hand waits; the other swings down onto it. */
  slap: {
    duration: 1.6,
    hits: [{ at: 0.66, x: 88, y: 92, angles: AROUND }],
    frame(t) {
      const give = ring(t, 0.66, 2, 5);
      const windUp = bump(t, 0.12, 0.66);
      return {
        left: {
          ...swing(t, [
            [0, DOWN],
            [0.4, 38],
            [0.6, 34],
            [0.66, 36],
            [0.7, DOWN, "out"],
          ]),
          hx: -3 * give,
          hy: 15 * give,
          sx: 6 * give,
          sy: 3 * windUp + 8 * give,
          fx: -3 * give,
        },
        right: {
          ...swing(t, [
            [0, DOWN],
            [0.36, -62],
            [0.5, -78, "out"],
            [0.66, 54, "in"],
            [0.7, DOWN],
          ]),
          gap: track(t, [
            [0, 0],
            [0.2, 16],
            [0.5, 16],
            [0.66, 0, "in"],
          ]),
          hx: 3 * give,
          hy: 15 * give,
          sx: -7 * windUp + 9 * give,
          sy: -6 * windUp + 10 * give,
          fx: -3 * give,
        },
        lift: track(t, [
          [0, 0],
          [0.3, 1],
          [0.52, 1],
          [0.66, 0, "in"],
        ]),
      };
    },
  },

  /** Lean back, knuckles together, then open into the grip. */
  bump: {
    duration: 1.7,
    hits: [{ at: 0.5, x: 90.5, y: 26, angles: AROUND }],
    frame(t) {
      const jolt = ring(t, 0.5, 3, 8);
      const settle = ring(t, 1.04, 2.1, 6.5);
      const lean = track(t, [
        [0, 0],
        [0.26, -15],
        [0.38, -18, "out"],
        [0.5, 7, "in"],
        [0.74, 4],
        [1.08, 0],
      ]);
      const pose: Pose = {
        angle: track(t, [
          [0, DOWN],
          [0.24, -6],
          [0.38, -3],
          [0.5, -8, "in"],
          [0.74, -8],
          [1.08, DOWN],
        ]),
        fist: track(t, [
          [0, 0],
          [0.2, 1],
          [0.74, 1],
          [0.95, 0],
        ]),
        gap: track(t, [
          [0, 0],
          [0.16, 23],
          [0.26, 30],
          [0.38, 31],
          [0.5, 20, "in"],
          [0.74, 20],
          [1.02, 0],
        ]),
        sx: lean - 6 * jolt + 4 * settle,
        hx: -Math.max(0, lean) + 6 * jolt - 4 * settle,
        sy: Math.abs(lean) / 6 + 5 * settle,
        hy: 6 * settle,
        fx: -2 * jolt,
      };
      return { left: pose, right: pose, lift: 0 };
    },
  },

  /** Palms meet overhead, press, grip, and come down together. */
  highfive: {
    duration: 2.4,
    hits: [{ at: 0.72, x: 88, y: -52, angles: OVERHEAD }],
    frame(t) {
      const press = ring(t, 0.72, 2.4, 6);
      const settle = ring(t, 1.62, 2.1, 6.5);
      const land = ring(t, 1.02, 2.4, 8);
      const hop = 18 * bump(t, 0.5, 1.02);
      const crouch = 6 * bump(t, 0.28, 0.55);
      const pose = (late: number, side: number): Pose => ({
        ...swing(t, [
          [0, DOWN],
          [0.4 + late, -98],
          [0.57 + late, -113, "out"],
          [0.72, -50, "in"],
          [1.16, -50],
          [1.66, DOWN],
        ]),
        gap: track(t, [
          [0, 0],
          [0.22, 20],
          [0.57, 20],
          [0.72, 0, "in"],
        ]),
        fx: -3 * land,
        fy: -hop,
        sx: 5 * press + 4 * settle,
        sy: crouch - hop + 5 * land + 5 * settle,
        hx: (4 * side - 5) * press - 4 * settle,
        hy: 9 * press + 6 * settle,
      });
      return {
        left: pose(0, 1),
        right: pose(0.03, -1),
        lift: track(t, [
          [0, 0],
          [0.3, 1],
          [0.57, 1],
          [0.72, 0, "in"],
        ]),
      };
    },
  },

  /** Slap high, slap low, bump, grip. */
  handshake: {
    duration: 3.1,
    hits: [
      { at: 0.58, x: 88, y: -46, angles: OVERHEAD },
      { at: 1.16, x: 88, y: 92, angles: AROUND },
      { at: 1.82, x: 90.5, y: 26, angles: AROUND },
    ],
    frame(t) {
      const high = ring(t, 0.58, 2.8, 9);
      const low = ring(t, 1.16, 2.6, 8);
      const jolt = ring(t, 1.82, 3, 8);
      const settle = ring(t, 2.32, 2.1, 6);
      const hop = 14 * bump(t, 0.4, 0.8);
      const crouch = 6 * bump(t, 0.2, 0.44) + 5 * bump(t, 0.85, 1.14);
      const lean = track(t, [
        [1.3, 0],
        [1.58, -15],
        [1.7, -18, "out"],
        [1.82, 7, "in"],
        [2.02, 4],
        [2.36, 0],
      ]);
      const pose: Pose = {
        ...swing(t, [
          [0, DOWN],
          [0.3, -98],
          [0.43, -112, "out"],
          [0.58, -50, "in"],
          [0.72, -50],
          [0.94, -16],
          [1.02, -20, "out"],
          [1.16, DOWN, "in"],
          [1.3, DOWN],
          [1.56, -6],
          [1.7, -3],
          [1.82, -8, "in"],
          [2.02, -8],
          [2.36, DOWN],
        ]),
        fist: track(t, [
          [1.32, 0],
          [1.52, 1],
          [2.02, 1],
          [2.22, 0],
        ]),
        gap: track(t, [
          [0, 0],
          [0.18, 20],
          [0.43, 20],
          [0.58, 0, "in"],
          [0.72, 0],
          [0.92, 24],
          [1.02, 24],
          [1.16, 0, "in"],
          [1.3, 0],
          [1.44, 23],
          [1.58, 30],
          [1.7, 31],
          [1.82, 20, "in"],
          [2.02, 20],
          [2.3, 0],
        ]),
        fx: -3 * low,
        fy: -hop,
        sx: lean + 4 * high + 6 * low - 6 * jolt + 5 * settle,
        sy: crouch - hop + 7 * low + 6 * settle,
        hx: -Math.max(0, lean) - 4 * high - 4 * low + 6 * jolt - 5 * settle,
        hy: 8 * high + 11 * low + 8 * settle,
      };
      return {
        left: pose,
        right: pose,
        lift: track(t, [
          [0, 0],
          [0.25, 1],
          [0.43, 1],
          [0.58, 0, "in"],
          [0.72, 0],
          [0.92, 1],
          [1.02, 1],
          [1.16, 0, "in"],
        ]),
      };
    },
  },

  /** One goes high, one goes low; they get it on the second try. */
  miss: {
    duration: 3.7,
    hits: [{ at: 2.3, x: 88, y: -52, angles: OVERHEAD }],
    frame(t) {
      const trip = track(t, [
        [0.56, 0],
        [0.76, 8, "in"],
        [0.88, 11, "out"],
        [1.22, 10],
        [1.6, 0],
      ]);
      const sag = track(t, [
        [0.74, 0],
        [0.9, 5],
        [1.25, 6],
        [1.6, 0],
      ]);
      const hop = 17 * bump(t, 0.5, 0.84) + 17 * bump(t, 2.08, 2.58);
      const crouch = 6 * bump(t, 0.28, 0.55) + 7 * bump(t, 1.85, 2.12);
      const wobble = ring(t, 0.88, 3.2, 7);
      const press = ring(t, 2.3, 2.4, 6);
      const settle = ring(t, 3.08, 2.1, 6.5);
      const pose = (keys: Key[], miss: number): Pose => ({
        ...swing(t, keys),
        gap: track(t, [
          [0, 0],
          [0.22, 20],
          [0.56, 20],
          [0.76, miss],
          [1.24, miss],
          [1.62, 20],
          [2.13, 20],
          [2.3, 0, "in"],
        ]),
        fy: -hop,
        sx: trip + 5 * press + 4 * settle,
        sy: sag + crouch - hop + 3 * wobble + 5 * settle,
        hx: -5 * press - 4 * settle,
        hy: 9 * press + 6 * settle + 5 * wobble,
      });
      return {
        left: pose(
          [
            [0, DOWN],
            [0.4, -98],
            [0.56, -113, "out"],
            [0.74, -62, "in"],
            [0.86, -55, "out"],
            [1.22, -56],
            [1.62, -70],
            [1.95, -98],
            [2.13, -112, "out"],
            [2.3, -50, "in"],
            [2.66, -50],
            [3.12, DOWN],
          ],
          -4,
        ),
        right: pose(
          [
            [0, DOWN],
            [0.4, -94],
            [0.56, -108, "out"],
            [0.76, 4, "in"],
            [0.88, 14, "out"],
            [1.26, 12],
            [1.68, -60],
            [1.98, -98],
            [2.16, -112, "out"],
            [2.3, -50, "in"],
            [2.66, -50],
            [3.12, DOWN],
          ],
          17,
        ),
        lift: track(t, [
          [0, 0],
          [0.3, 1],
          [2.13, 1],
          [2.3, 0, "in"],
        ]),
      };
    },
  },

  /** Walking on the spot, for loading. */
  stride: {
    duration: null,
    hits: [],
    frame(t) {
      const phase = (t / 1.7) * 2 * Math.PI;
      const step = Math.sin(phase);
      const ramp = track(t, [
        [0, 0],
        [0.6, 1],
      ]);
      const dip = 2.4 * Math.cos(2 * phase) * ramp;
      const liftOf = (side: number) => ramp * Math.max(0, side * step) ** 2;
      const [leftUp, rightUp] = [liftOf(1), liftOf(-1)];
      const pose = (up: number, side: number): Pose => {
        const sx = side * 3.2 * step * ramp;
        const sy = -6 * up + dip * 0.5;
        return {
          fx: 3.5 * up,
          fy: -15 * up,
          sx,
          sy,
          hx: -0.2 * sx,
          hy: dip - 3 * (leftUp + rightUp) - sy,
        };
      };
      return { left: pose(leftUp, 1), right: pose(rightUp, -1), lift: 0 };
    },
  },
};

export const REST: Frame = { left: {}, right: {}, lift: 0 };

/** Short lines that fly out from where the hands meet. */
export function sparks(motion: Motion, t: number) {
  const reach = (from: number, to: number, x: number) => mix(from, to, ease("out", clamp(x)));
  return motion.hits.flatMap((hit) => {
    const age = (t - hit.at) / 0.34;
    if (age <= 0 || age >= 1) return [];
    const inner = reach(30, 62, age);
    const outer = Math.max(inner, reach(40, 66, age * 1.7));
    return hit.angles.map((angle) => ({
      from: add([hit.x, hit.y], direction(angle), inner),
      to: add([hit.x, hit.y], direction(angle), outer),
      opacity: clamp(4 * (1 - age)),
    }));
  });
}
