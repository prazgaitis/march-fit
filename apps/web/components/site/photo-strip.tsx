"use client";

import { useEffect, useRef, useState } from "react";

import { getOptimizedMediaUrl, isMediaOptimizerConfigured } from "@/lib/media-optimizer";
import { DRIFT, settle, wrapOffset } from "@/lib/strip-motion";

/** Members' photos from March 2026. Remove an ID here to take a photo off the site. */
const PHOTOS = [
  "cfi:f8decdb3-bcec-469d-1a6a-109bccd10e00",
  "cfi:9b303edc-c518-457b-a658-21fe42a92000",
  "cfi:6edbcb67-b040-4eb8-363f-4dedd046c700",
  "cfi:79a19db7-7a66-4646-f550-a6fb27822700",
  "cfi:cf609ce6-a8ae-4af4-0643-53618fea1500",
  "cfi:ea213936-9b41-485e-9b28-4f5cdfcfed00",
  "cfi:c48f9ef5-ed43-44f2-bf76-ef8c81935300",
  "cfi:c35e3683-f4ea-46a3-4086-6fce90fc0300",
  "cfi:c0301ecd-e3db-4047-2aef-10bf0c7da600",
  "cfi:54308728-fd64-44f9-bf20-6d17de01a800",
  "cfi:95a194a4-d2f8-4798-58fb-6277068d7000",
  "cfi:9a6951d9-910c-47d3-032d-c826c3e46700",
];

/** Sets of photos in the row, so it still fills very wide screens while looping. */
const COPIES = 3;
const MAX_FLICK = 2500;

/** A row of photos that drifts on its own, and can be dragged, flicked or scrolled sideways. */
export function PhotoStrip() {
  const strip = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState<string[]>([]);

  useEffect(() => {
    const el = strip.current;
    const track = row.current;
    if (!el || !track) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let offset = 0;
    let velocity = 0;
    let hovering = false;
    let drag: { id: number; x: number; time: number } | null = null;
    let last = performance.now();
    let frame = 0;

    const move = (by: number) => {
      offset = wrapOffset(offset + by, track.scrollWidth / COPIES);
      track.style.transform = `translate3d(${offset}px, 0, 0)`;
    };

    const tick = (now: number) => {
      const seconds = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!drag) {
        velocity = settle(velocity, seconds, hovering || reduced.matches ? 0 : DRIFT);
        if (Math.abs(velocity) > 0.5) move(velocity * seconds);
      }
      frame = requestAnimationFrame(tick);
    };

    const onDown = (event: PointerEvent) => {
      if (drag || event.button !== 0) return;
      drag = { id: event.pointerId, x: event.clientX, time: event.timeStamp };
      velocity = 0;
      el.setPointerCapture(event.pointerId);
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerId !== drag?.id) return;
      const by = event.clientX - drag.x;
      const seconds = Math.max(0.001, (event.timeStamp - drag.time) / 1000);
      velocity = Math.max(-MAX_FLICK, Math.min(MAX_FLICK, velocity * 0.4 + (by / seconds) * 0.6));
      drag.x = event.clientX;
      drag.time = event.timeStamp;
      move(by);
    };
    const onUp = (event: PointerEvent) => {
      if (event.pointerId !== drag?.id) return;
      // Holding still before letting go isn't a flick.
      if (event.timeStamp - drag.time > 80) velocity = 0;
      drag = null;
    };
    const onEnter = (event: PointerEvent) => {
      hovering = event.pointerType === "mouse";
    };
    const onLeave = () => {
      hovering = false;
    };
    const onWheel = (event: WheelEvent) => {
      // Leave vertical scrolling to the page.
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      event.preventDefault();
      velocity = 0;
      move(-event.deltaX);
    };

    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("pointerenter", onEnter);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("wheel", onWheel, { passive: false });
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("pointerenter", onEnter);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("wheel", onWheel);
    };
  }, []);

  if (!isMediaOptimizerConfigured) return null;
  const photos = PHOTOS.filter((id) => !failed.includes(id));

  return (
    <div
      ref={strip}
      role="img"
      aria-label="Photos from March Fitness 2026"
      className="relative w-full cursor-grab touch-pan-y select-none overflow-hidden active:cursor-grabbing"
    >
      <div ref={row} className="flex w-max will-change-transform">
        {Array.from({ length: COPIES }, () => photos).flat().map((id, i) => (
          <img
            key={`${id}-${Math.floor(i / photos.length)}`}
            src={getOptimizedMediaUrl(id, "thumbnail")}
            alt=""
            draggable={false}
            decoding="async"
            // A photo can fail before React is listening for errors.
            ref={(img) => {
              if (img?.complete && img.naturalWidth === 0 && !failed.includes(id)) {
                setFailed((ids) => [...ids, id]);
              }
            }}
            onError={() => setFailed((ids) => (ids.includes(id) ? ids : [...ids, id]))}
            className="mr-2.5 h-[150px] w-28 shrink-0 rounded-xl bg-[#192030] object-cover sm:mr-3 sm:h-[200px] sm:w-[150px]"
          />
        ))}
      </div>
    </div>
  );
}
