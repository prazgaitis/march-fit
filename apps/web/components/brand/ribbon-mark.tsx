"use client";

import { useEffect, useId, useRef, useState } from "react";

import { cn } from "@/lib/utils";
import {
  armOutline,
  legCorners,
  MOTIONS,
  type Point,
  type Pose,
  REST,
  type RibbonMotion,
  sparks,
} from "./ribbon-motion";

const n = (value: number) => value.toFixed(2);
const at = ([x, y]: Point) => `${n(x)} ${n(y)}`;

const legPath = (pose: Pose, right: boolean) =>
  `${legCorners(pose, right)
    .map(([a, b, c], i) => `${i ? "L" : "M"}${at(a)}Q${at(b)} ${at(c)}`)
    .join("")}Z`;

const pointsPath = (points: Point[]) => `M${points.map(at).join("L")}Z`;

const STATIC_LEFT = {
  leg: legPath(REST.left, false),
  arm: pointsPath(armOutline(REST.left, false).points),
};
const STATIC_RIGHT = {
  leg: legPath(REST.right, true),
  arm: pointsPath(armOutline(REST.right, true).points),
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Moves everything in the mark to time `t`, or back to the plain logo. */
function draw(svg: SVGSVGElement, motion: RibbonMotion, t: number | null) {
  const { left, right, lift } = t === null ? REST : MOTIONS[motion].frame(t);
  const [leftArm, rightArm] = [armOutline(left, false), armOutline(right, true)];
  const paths: Record<string, string> = {
    lleg: legPath(left, false),
    rleg: legPath(right, true),
    larm: pointsPath(leftArm.points),
    rarm: pointsPath(rightArm.points),
  };
  for (const el of svg.querySelectorAll<SVGPathElement>("[data-d]")) {
    el.setAttribute("d", paths[el.dataset.d ?? ""]);
  }

  // Shading moves with each figure, so the arm and leg stay the same color where they meet.
  const shade = (name: string, y1: number, y2: number) => {
    const el = svg.querySelector(`[data-shade="${name}"]`);
    el?.setAttribute("y1", n(y1));
    el?.setAttribute("y2", n(y2));
  };
  for (const [side, pose, fold, end] of [
    ["l", left, leftArm.fold, 120],
    ["r", right, rightArm.fold, 124],
  ] as const) {
    const y = pose.sy ?? 0;
    shade(`${side}leg`, 40 + y, 164 + y);
    shade(`${side}arm`, lerp(-70, 0, fold) + y, lerp(60, end, fold) + y);
  }

  // The front hand's shadow spreads as it lifts away from the back one.
  const [soft, tight] = svg.querySelectorAll("[data-hand-shadow] path");
  soft?.setAttribute("transform", `translate(${n(-6 - 9 * lift)} ${n(1 + 13 * lift)})`);
  tight?.setAttribute("transform", `translate(${n(-1.8 - 7 * lift)} ${n(0.3 + 9 * lift)})`);
  tight?.setAttribute("opacity", n(0.42 * (1 - 0.75 * lift)));

  const lines = t === null ? [] : sparks(MOTIONS[motion], t);
  svg.querySelectorAll("[data-spark]").forEach((el, i) => {
    const line = lines[i];
    el.setAttribute("opacity", line ? n(line.opacity) : "0");
    if (!line) return;
    el.setAttribute("d", `M${at(line.from)}L${at(line.to)}`);
  });
}

const SPARKS = [0, 1, 2, 3, 4, 5];

export type RibbonMode = "static" | RibbonMotion;

/**
 * The holding-hands M. Motions play once and end on the plain logo, except
 * `stride`, which loops. Raised arms draw outside the box, so leave room above.
 */
export function RibbonMark({
  mode = "static",
  replayable = false,
  className,
  label = "March Fitness",
}: {
  mode?: RibbonMode;
  /** Tapping the mark plays the motion again. */
  replayable?: boolean;
  className?: string;
  label?: string;
}) {
  const rawId = useId();
  const k = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [plays, setPlays] = useState(0);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || mode === "static") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const { duration } = MOTIONS[mode];
    // Hold on the logo briefly so the page settles before the hands move.
    const start = performance.now() + (duration !== null && plays === 0 ? 350 : 0);
    let raf = requestAnimationFrame(function frame(now) {
      const t = Math.max(0, (now - start) / 1000);
      if (duration !== null && t >= duration) {
        draw(svg, mode, null);
        return;
      }
      draw(svg, mode, t);
      raf = requestAnimationFrame(frame);
    });
    return () => {
      cancelAnimationFrame(raf);
      draw(svg, mode, null);
    };
  }, [mode, plays]);

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 176 164"
      role="img"
      aria-label={label}
      onClick={replayable ? () => setPlays((count) => count + 1) : undefined}
      className={cn(
        "block overflow-visible select-none",
        replayable && "cursor-pointer",
        className,
      )}
    >
      <defs>
        <linearGradient
          id={`${k}-l`}
          data-shade="larm"
          gradientUnits="userSpaceOnUse"
          x1="0"
          x2="0"
          y1="0"
          y2="120"
        >
          <stop stopColor="#E19AB0" />
          <stop offset="0.55" stopColor="#D889A2" />
          <stop offset="1" stopColor="#D889A2" />
        </linearGradient>
        <linearGradient
          id={`${k}-ll`}
          data-shade="lleg"
          gradientUnits="userSpaceOnUse"
          x1="0"
          x2="0"
          y1="40"
          y2="164"
        >
          <stop stopColor="#C2718C" />
          <stop offset="0.55" stopColor="#D889A2" />
          <stop offset="1" stopColor="#D889A2" />
        </linearGradient>
        <linearGradient
          id={`${k}-r`}
          data-shade="rarm"
          gradientUnits="userSpaceOnUse"
          x1="0"
          x2="0"
          y1="0"
          y2="124"
        >
          <stop stopColor="#F2DB90" />
          <stop offset="0.55" stopColor="#ECD078" />
          <stop offset="1" stopColor="#F2DB90" />
        </linearGradient>
        <linearGradient
          id={`${k}-rl`}
          data-shade="rleg"
          gradientUnits="userSpaceOnUse"
          x1="0"
          x2="0"
          y1="40"
          y2="164"
        >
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
        <g fill="#4A1830" data-hand-shadow="">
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

      {/* Lines that fly out when the hands meet. */}
      <g stroke="#F7F4F0" strokeWidth="6" strokeLinecap="round">
        {SPARKS.map((i) => (
          <path key={i} data-spark="" opacity="0" />
        ))}
      </g>
    </svg>
  );
}
