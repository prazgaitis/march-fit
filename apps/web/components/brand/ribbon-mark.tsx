"use client";

import { useEffect, useId, useRef, useState } from "react";

import { cn } from "@/lib/utils";

type Pose = {
  x: number;
  fx: number;
  fy: number;
  sx: number;
  sy: number;
  hx: number;
  hy: number;
  leg: number;
  arm: number;
};

const W = 176;
const R = 20.5;
const REST: Pose = { x: 0, fx: 0, fy: 0, sx: 0, sy: 0, hx: 0, hy: 0, leg: 1, arm: 1 };

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const seg = (t: number, a: number, b: number, e: (v: number) => number = (v) => v) =>
  e(clamp((t - a) / (b - a)));
const out = (x: number) => 1 - (1 - x) ** 3;
const out5 = (x: number) => 1 - (1 - x) ** 5;
const inOut = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
const ring = (t: number, at: number, hz: number, damp: number) =>
  t < at ? 0 : Math.exp(-damp * (t - at)) * Math.sin((t - at) * hz * 2 * Math.PI);
const f = (n: number) => n.toFixed(2);

function bez(
  a: [number, number],
  b: [number, number],
  c: [number, number],
  d: [number, number],
  t: number,
): [number, number] {
  const u = 1 - t;
  return [
    u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
    u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1],
  ];
}

function shape(p: Pose, right: boolean) {
  const X = (x: number) => (right ? W - x - p.x : x + p.x);
  const P = ([x, y]: [number, number]) => `${f(X(x))} ${f(y)}`;
  const grow = p.leg;
  const foot: [number, number] = [R + p.fx, 164 + p.fy];
  const top: [number, number] = [
    mix(foot[0], R + p.sx, grow),
    mix(foot[1] - 41, 35 + p.sy, grow),
  ];
  const rt = mix(19, 5, clamp(p.arm * 5));
  const rb = 18.5;
  const at = (side: number, y: number) =>
    mix(top[0], foot[0], (y - top[1]) / (foot[1] - top[1])) + side * R;
  const [ty, by] = [top[1], foot[1]];
  const leg =
    `M${P([at(-1, ty + rt), ty + rt])}Q${P([at(-1, ty), ty])} ${P([at(-1, ty) + rt, ty])}` +
    `L${P([at(1, ty) - rt, ty])}Q${P([at(1, ty), ty])} ${P([at(1, ty + rt), ty + rt])}` +
    `L${P([at(1, by - rb), by - rb])}Q${P([at(1, by), by])} ${P([at(1, by) - rb, by])}` +
    `L${P([at(-1, by) + rb, by])}Q${P([at(-1, by), by])} ${P([at(-1, by - rb), by - rb])}Z`;

  let arm = "";
  if (p.arm > 0.002) {
    const s = ([x, y]: [number, number]): [number, number] => [x + p.sx, y + p.sy];
    const H: [number, number] = right ? [83 + p.hx, 101 + p.hy] : [88 + p.hx, 98 + p.hy];
    const d: [number, number] = [H[0] - 34 - p.sx, H[1] - 30 - p.sy];
    const n = Math.hypot(d[0], d[1]);
    const u: [number, number] = [d[0] / n, d[1] / n];
    const up: [number, number] = [H[0] + R * u[1], H[1] - R * u[0]];
    const lo: [number, number] = [H[0] - R * u[1], H[1] + R * u[0]];
    const back = (q: [number, number], k: number): [number, number] => [
      q[0] - u[0] * k,
      q[1] - u[1] * k,
    ];
    const A = s([0, 43]);
    const split = 0.3;
    const swell = Math.sin((clamp(p.arm / 0.3) * Math.PI) / 2);
    const reach = mix(0.44, 1, clamp((p.arm - 0.12) / 0.88));
    const rim = (t: number) =>
      t < split
        ? bez(A, s([0, 15]), s([6, 0]), s([23, 0]), t / split)
        : bez(s([23, 0]), s([44, 0]), back(up, 44), up, (t - split) / (1 - split));
    const low = (t: number) =>
      t < split
        ? bez(A, s([5, 38]), s([14, 36]), s([22, 43]), t / split)
        : bez(s([22, 43]), s([35, 54]), back(lo, 34), lo, (t - split) / (1 - split));
    const hi = (t: number): [number, number] => {
      const h = rim(t);
      const l = low(t);
      return [mix(l[0], h[0], swell), mix(l[1], h[1], swell)];
    };
    const N = 26;
    const a: string[] = [];
    const b: string[] = [];
    for (let i = 0; i <= N; i++) {
      const t = (reach * i) / N;
      a.push(P(hi(t)));
      b.unshift(P(low(t)));
    }
    const e1 = hi(reach);
    const e2 = low(reach);
    const r = Math.hypot(e1[0] - e2[0], e1[1] - e2[1]) / 2;
    const tilt = (Math.atan2(e2[1] - e1[1], X(e2[0]) - X(e1[0])) * 180) / Math.PI;
    const bulge = mix(0.5, 1, clamp(p.arm * 1.3 - 0.3));
    arm = `M${a.join("L")}A${f(r)} ${f(r * bulge)} ${f(tilt)} 0 ${right ? 0 : 1} ${b.join("L")}Z`;
  }
  return { leg, arm };
}

const STATIC_LEFT = shape(REST, false);
const STATIC_RIGHT = shape(REST, true);

export type RibbonMode = "static" | "clasp" | "stride" | "highfive";

/**
 * The Holding-Hands Ribbon M mark, traced from the Midnight (Rose Berry +
 * Buttercream) colorway with optional live motion modes.
 */
export function RibbonMark({
  mode = "static",
  className,
  label = "March Fitness",
}: {
  mode?: RibbonMode;
  className?: string;
  label?: string;
}) {
  const rawId = useId();
  const k = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [tapCount, setTapCount] = useState(0);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || mode === "static") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const paths = Array.from(svg.querySelectorAll<SVGPathElement>("[data-d]"));
    const apply = (l: Partial<Pose>, r: Partial<Pose>) => {
      const a = shape({ ...REST, ...l }, false);
      const b = shape({ ...REST, ...r }, true);
      const map: Record<string, string> = {
        lleg: a.leg,
        larm: a.arm,
        rleg: b.leg,
        rarm: b.arm,
      };
      for (const p of paths) {
        const key = p.dataset.d;
        if (key) p.setAttribute("d", map[key]);
      }
    };

    let raf = 0;
    const start = performance.now();

    const frame = (now: number) => {
      const t = (now - start) / 1000;

      if (mode === "clasp") {
        const squeeze = ring(t, 1.28, 2.1, 6.5);
        const side = (d: number): Partial<Pose> => ({
          x: -78 * (1 - seg(t, d, 0.8 + d, out5)),
          leg: seg(t, 0.08 + d, 0.72 + d, inOut),
          arm: seg(t, 0.56 + d * 2, 1.2 + d * 2, inOut),
          hx: 5 * squeeze,
          hy: 7 * squeeze,
          sx: 5 * squeeze,
          sy: 5 * squeeze,
        });
        apply(side(0), side(0.07));
        if (t < 2.2) raf = requestAnimationFrame(frame);
        else apply({}, {});
        return;
      }

      if (mode === "stride") {
        const ph = (t / 1.7) * 2 * Math.PI;
        const s = Math.sin(ph);
        const ramp = seg(t, 0, 0.6, inOut);
        const up = (dir: number) => ramp * Math.max(0, dir * s) ** 2;
        const L = up(1);
        const Q = up(-1);
        const sway = 3.2 * s * ramp;
        const dip = 2.4 * Math.cos(2 * ph) * ramp;
        const leg = (lift: number, dir: number): Partial<Pose> => ({
          fy: -15 * lift,
          fx: 3.5 * lift,
          sy: -6 * lift + dip * 0.5,
          sx: dir * sway,
          hx: dir * sway * 0.8,
          hy: dip - 3 * (L + Q),
        });
        apply(leg(L, 1), leg(Q, -1));
        raf = requestAnimationFrame(frame);
        return;
      }

      if (mode === "highfive") {
        const HIT = 0.34;
        const open = t < HIT ? seg(t, 0, 0.2, out) * (1 - seg(t, 0.22, HIT, (x) => x * x)) : 0;
        const hit = ring(t, HIT, 2.6, 6);
        const hop = t > HIT ? Math.sin(Math.PI * seg(t, HIT + 0.06, HIT + 0.5)) * 12 : 0;
        const side: Partial<Pose> = {
          hx: -23 * open + 8 * hit,
          hy: -20 * open + 9 * hit - hop * 0.6,
          sx: -7 * open + 8 * hit,
          sy: 4 * open + 7 * hit - hop,
          fx: -4 * hit,
          fy: -hop,
        };
        apply(side, side);
        if (t < 1.6) raf = requestAnimationFrame(frame);
        else apply({}, {});
      }
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [mode, tapCount]);

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 176 164"
      role="img"
      aria-label={label}
      onClick={mode === "highfive" ? () => setTapCount((n) => n + 1) : undefined}
      className={cn(
        "block overflow-visible select-none",
        mode === "highfive" && "cursor-pointer",
        className,
      )}
    >
      <defs>
        <linearGradient id={`${k}-l`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2="120">
          <stop stopColor="#E19AB0" />
          <stop offset="0.55" stopColor="#D889A2" />
          <stop offset="1" stopColor="#D889A2" />
        </linearGradient>
        <linearGradient id={`${k}-ll`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="40" y2="164">
          <stop stopColor="#C2718C" />
          <stop offset="0.55" stopColor="#D889A2" />
          <stop offset="1" stopColor="#D889A2" />
        </linearGradient>
        <linearGradient id={`${k}-r`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2="124">
          <stop stopColor="#F2DB90" />
          <stop offset="0.55" stopColor="#ECD078" />
          <stop offset="1" stopColor="#F2DB90" />
        </linearGradient>
        <linearGradient id={`${k}-rl`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="40" y2="164">
          <stop stopColor="#DDBD60" />
          <stop offset="0.55" stopColor="#ECD078" />
          <stop offset="1" stopColor="#ECD078" />
        </linearGradient>
        <filter id={`${k}-soft`} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
        <filter id={`${k}-tight`} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="1.5" />
        </filter>
        <clipPath id={`${k}-lleg`}>
          <path data-d="lleg" d={STATIC_LEFT.leg} />
        </clipPath>
        <clipPath id={`${k}-larm`}>
          <path data-d="larm" d={STATIC_LEFT.arm} />
        </clipPath>
        <clipPath id={`${k}-rleg`}>
          <path data-d="rleg" d={STATIC_RIGHT.leg} />
        </clipPath>
      </defs>

      <g>
        <path data-d="lleg" d={STATIC_LEFT.leg} fill={`url(#${k}-ll)`} />
        <g clipPath={`url(#${k}-lleg)`}>
          <g fill="#4E1B32">
            <path
              data-d="larm"
              d={STATIC_LEFT.arm}
              transform="translate(0 8)"
              filter={`url(#${k}-soft)`}
              opacity="0.5"
            />
            <path
              data-d="larm"
              d={STATIC_LEFT.arm}
              transform="translate(0 2.4)"
              filter={`url(#${k}-tight)`}
              opacity="0.42"
            />
          </g>
        </g>
      </g>

      <g>
        <path data-d="rleg" d={STATIC_RIGHT.leg} fill={`url(#${k}-rl)`} />
        <g clipPath={`url(#${k}-rleg)`}>
          <g fill="#6B4A0C">
            <path
              data-d="rarm"
              d={STATIC_RIGHT.arm}
              transform="translate(0 8)"
              filter={`url(#${k}-soft)`}
              opacity="0.5"
            />
            <path
              data-d="rarm"
              d={STATIC_RIGHT.arm}
              transform="translate(0 2.4)"
              filter={`url(#${k}-tight)`}
              opacity="0.42"
            />
          </g>
        </g>
      </g>

      <path data-d="larm" d={STATIC_LEFT.arm} fill={`url(#${k}-l)`} />

      <g clipPath={`url(#${k}-larm)`}>
        <g fill="#4A1830">
          <path
            data-d="rarm"
            d={STATIC_RIGHT.arm}
            transform="translate(-6 1)"
            filter={`url(#${k}-soft)`}
            opacity="0.5"
          />
          <path
            data-d="rarm"
            d={STATIC_RIGHT.arm}
            transform="translate(-1.8 0.3)"
            filter={`url(#${k}-tight)`}
            opacity="0.42"
          />
        </g>
      </g>

      <path data-d="rarm" d={STATIC_RIGHT.arm} fill={`url(#${k}-r)`} />
    </svg>
  );
}
